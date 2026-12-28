//! `continuum-rust-codemod [--dry-run] [--keep=<list>] <dirs...>`
//!
//! Each line of the list is `[async ]<file>[#<function>]` and keeps the loops
//! (only those that await, with `async`) of that function or file as written.

use std::{
	collections::{BTreeMap, BTreeSet},
	fs, io,
	path::{Path, PathBuf},
	process::ExitCode,
};

use continuum_rust_codemod::{FileFacts, Keep, Tree, facts, rewrite};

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

/// The paths a `mod name;` in `file` can resolve to, without extension.
fn module_paths(file: &Path, name: &str) -> [PathBuf; 2] {
	let dir = file.parent().unwrap_or_else(|| Path::new(""));
	let stem = file.file_stem().unwrap_or_default();
	[dir.join(name), dir.join(stem).join(name)]
}

fn add_dependency(manifest: &Path) -> io::Result<()> {
	let text = fs::read_to_string(manifest)?;
	if text.contains("name = \"omp-continuum\"") || text.lines().any(|line| line.starts_with("omp-continuum")) {
		return Ok(());
	}
	let line = "omp-continuum.workspace = true\n";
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
		test_modules.extend(declared.iter().flat_map(|name| module_paths(path, name)));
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
