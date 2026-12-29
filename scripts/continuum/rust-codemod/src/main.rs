//! `continuum-rust-codemod [--dry-run] [--keep=<list>] <dirs...>`
//!
//! Each line of the list is `[async ]<file>[#<function>]` and keeps the loops
//! (only those that await, with `async`) of that function or file as written.

use std::{
	collections::{BTreeMap, BTreeSet},
	fs, io,
	path::{Component, Path, PathBuf},
	process::ExitCode,
};

use continuum_rust_codemod::{FileFacts, Keep, TestModule, Tree, facts, rewrite};

const SKIPPED_DIRS: [&str; 7] = ["vendor", "target", "tests", "benches", "fixtures", "node_modules", ".git"];

fn rust_files(dir: &Path, out: &mut Vec<PathBuf>) -> io::Result<()> {
	fs::read_dir(dir)?.try_for_each(|entry| {
		let entry = entry?;
		let path = entry.path();
		let name = entry.file_name().to_string_lossy().into_owned();
		if entry.file_type()?.is_dir() {
			if !SKIPPED_DIRS.contains(&name.as_str()) {
				rust_files(&path, out)?;
			}
		} else if name.ends_with(".rs") && !matches!(name.as_str(), "tests.rs" | "test.rs" | "build.rs") {
			out.push(path);
		}
		Ok(())
	})
}

/// Whether `path` belongs to an out-of-line test-only module.
fn test_only(path: &Path, test_modules: &BTreeSet<PathBuf>) -> bool {
	test_modules.iter().any(|module| path.starts_with(module) || path == module.with_extension("rs"))
}

/// Where `file`'s out-of-line `module` lives: the file a `#[path]` names, else
/// the module's path without extension.
fn module_path(file: &Path, module: &TestModule) -> PathBuf {
	let dir = file.parent().unwrap_or_else(|| Path::new(""));
	let stem = file.file_stem().unwrap_or_default();
	// `mod x;` names a sibling in `mod.rs` and in a crate root, else a child of the file's stem.
	let root = matches!(stem.to_str(), Some("mod" | "lib" | "main"))
		|| dir.ends_with("src/bin")
		|| (!dir.components().any(|part| part.as_os_str() == "src")
			&& matches!(dir.file_name().and_then(|n| n.to_str()), Some("tests" | "benches" | "examples")));
	let base = if module.from_dir || root { dir.to_path_buf() } else { dir.join(stem) };
	// A `#[path]` may climb with `..`; the walked file paths never do.
	base.join(&module.path).components().fold(PathBuf::new(), |mut path, part| {
		if part == Component::ParentDir && path.file_name().is_some() {
			path.pop();
		} else {
			path.push(part);
		}
		path
	})
}

fn add_dependency(manifest: &Path) -> io::Result<()> {
	let text = fs::read_to_string(manifest)?;
	if text.contains("name = \"continuum-kernel\"") || text.lines().any(|line| line.starts_with("continuum-kernel")) {
		return Ok(());
	}
	let line = "continuum-kernel.workspace = true\n";
	let updated = match text.split_once("[dependencies]\n") {
		Some((head, tail)) => format!("{head}[dependencies]\n{line}{tail}"),
		None => format!("{}\n\n[dependencies]\n{line}", text.trim_end()),
	};
	fs::write(manifest, updated)?;
	add_bazel_dependency(&manifest.with_file_name("BUILD.bazel"))
}

fn add_bazel_dependency(build: &Path) -> io::Result<()> {
	if !build.exists() {
		return Ok(());
	}
	let text = fs::read_to_string(build)?;
	if text.contains("//crates/continuum") {
		return Ok(());
	}
	let listed = "deps = all_crate_deps(normal = True) + [";
	let updated = if text.contains(listed) {
		text.replace(listed, &format!("{listed}\n        \"//crates/continuum\","))
	} else {
		text.replace(
			"deps = all_crate_deps(normal = True),",
			"deps = all_crate_deps(normal = True) + [\"//crates/continuum\"],",
		)
	};
	fs::write(build, updated)
}

fn kept(list: &str) -> BTreeMap<PathBuf, Keep> {
	let mut kept = BTreeMap::<PathBuf, Keep>::new();
	list.lines().map(str::trim).filter(|line| !line.is_empty()).for_each(|line| {
		let (suspending, line) = match line.strip_prefix("async ") {
			Some(rest) => (true, rest),
			None => (false, line),
		};
		let (file, function) = line.split_once('#').unwrap_or((line, "*"));
		let keep = kept.entry(PathBuf::from(file)).or_default();
		let set = if suspending { &mut keep.suspending } else { &mut keep.all };
		set.insert(function.to_owned());
	});
	kept
}

fn run(dry_run: bool, keep: &BTreeMap<PathBuf, Keep>, dirs: &[String]) -> io::Result<()> {
	let mut files = Vec::new();
	dirs.iter().try_for_each(|dir| rust_files(Path::new(dir), &mut files))?;
	files.sort();

	let mut tree = Tree::default();
	let mut test_modules = BTreeSet::new();
	files.iter().try_for_each(|path| {
		let FileFacts { exiting_macros, test_modules: declared, aliases } =
			facts(&fs::read_to_string(path)?);
		tree.exiting_macros.extend(exiting_macros);
		aliases.into_iter().for_each(|(name, alias)| tree.alias(name, alias));
		test_modules.extend(declared.iter().map(|module| module_path(path, module)));
		io::Result::Ok(())
	})?;

	let none = Keep::default();
	let (mut converted, mut manual, mut changed) = (0_usize, 0_usize, 0_usize);
	let mut manifests = BTreeSet::new();
	files.iter().filter(|path| !test_only(path, &test_modules)).try_for_each(|path| {
		let source = fs::read_to_string(path)?;
		let keep = keep.get(path).unwrap_or(&none);
		let report = match rewrite(&source, &tree, keep) {
			Ok(report) => report,
			Err(error) => {
				println!("MANUAL {}:{} {error}", path.display(), error.span().start().line);
				manual += 1;
				return Ok(());
			},
		};
		report.manual.iter().for_each(|(line, reason)| println!("MANUAL {}:{line} {reason}", path.display()));
		manual += report.manual.len();
		converted += report.converted;
		let Some(output) = report.output else { return Ok(()) };
		changed += 1;
		if report.uses_kernel {
			manifests.extend(path.ancestors().skip(1).map(|dir| dir.join("Cargo.toml")).find(|file| file.exists()));
		}
		if dry_run { Ok(()) } else { fs::write(path, output) }
	})?;
	if !dry_run {
		manifests.iter().try_for_each(|manifest| add_dependency(manifest))?;
	}
	let verb = if dry_run { "would convert" } else { "converted" };
	println!("{verb} {converted} loops in {changed} files; {manual} MANUAL");
	Ok(())
}

#[cfg(test)]
mod module_path_tests {
	use super::*;

	#[test]
	fn test_modules_resolve_from_the_declaring_file_and_its_inline_modules() {
		let source = "#[cfg(test)]\nmod suites;\nmod outer { #[cfg(test)] mod cases; }\n#[cfg(test)]\nmod inline { mod helper; }\n";
		let resolved = |file: &str| {
			facts(source)
				.test_modules
				.iter()
				.map(|module| module_path(Path::new(file), module))
				.collect::<Vec<_>>()
		};
		let under = |base: &str| {
			["suites", "outer/cases", "inline/helper"].map(|name| Path::new(base).join(name)).to_vec()
		};
		assert_eq!(resolved("a/src/trace.rs"), under("a/src/trace"));
		assert_eq!(resolved("a/src/lib.rs"), under("a/src"));
		assert_eq!(resolved("a/src/trace/mod.rs"), under("a/src/trace"));
		let modules = resolved("a/src/trace.rs").into_iter().collect();
		assert!(!test_only(Path::new("a/src/suites.rs"), &modules));
		assert!(test_only(Path::new("a/src/trace/suites.rs"), &modules));
	}

	#[test]
	fn a_path_attribute_resolves_against_the_declaring_files_directory() {
		let source = r#"
			#[cfg(test)]
			#[path = "remap_tests.rs"]
			mod remap_tests;
			#[cfg(test)]
			#[path = "../shared/cases.rs"]
			mod cases;
			mod outer { #[cfg(test)] #[path = "deep.rs"] mod deep; }
			#[path = "moved"]
			mod inline { #[cfg(test)] mod helper; }
		"#;
		let modules: BTreeSet<PathBuf> = facts(source)
			.test_modules
			.iter()
			.map(|module| module_path(Path::new("a/src/x11/input.rs"), module))
			.collect();
		let expected = [
			"a/src/x11/remap_tests.rs",
			"a/src/shared/cases.rs",
			"a/src/x11/input/outer/deep.rs",
			"a/src/x11/moved/helper",
		];
		assert_eq!(modules, expected.into_iter().map(PathBuf::from).collect());
		assert!(test_only(Path::new("a/src/x11/remap_tests.rs"), &modules));
		assert!(!test_only(Path::new("a/src/x11/input.rs"), &modules));
	}
}

fn main() -> ExitCode {
	let (flags, dirs): (Vec<String>, Vec<String>) =
		std::env::args().skip(1).partition(|arg| arg.starts_with("--"));
	let dry_run = flags.iter().any(|flag| flag == "--dry-run");
	let list = flags.iter().find_map(|flag| flag.strip_prefix("--keep="));
	let known = |flag: &String| flag == "--dry-run" || flag.starts_with("--keep=");
	if dirs.is_empty() || !flags.iter().all(known) {
		eprintln!("usage: continuum-rust-codemod [--dry-run] [--keep=<list>] <dirs...>");
		return ExitCode::from(2);
	}
	let outcome = list
		.map_or_else(|| Ok(String::new()), fs::read_to_string)
		.and_then(|list| run(dry_run, &kept(&list), &dirs));
	match outcome {
		Ok(()) => ExitCode::SUCCESS,
		Err(error) => {
			eprintln!("error: {error}");
			ExitCode::FAILURE
		},
	}
}
