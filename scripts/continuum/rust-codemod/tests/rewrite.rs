use std::{fs, path::Path, process::Command};

use continuum_rust_codemod::{Keep, Tree, facts, rewrite};

const INPUT: &str = include_str!("fixtures/loops.rs");

const MAIN: &str = r#"
mod after;
mod before;

macro_rules! same {
	($name:ident($($arg:expr),*)) => {
		assert_eq!(before::$name($($arg),*), after::$name($($arg),*), stringify!($name));
	};
}

fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
	let mut future = std::pin::pin!(future);
	let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
	continuum_kernel::unfold(|| match future.as_mut().poll(&mut cx) {
		std::task::Poll::Ready(value) => Some(value),
		std::task::Poll::Pending => None,
	})
}

fn main() {
	let v = [1, 2, 3, 4, 5];
	same!(plain(&v));
	same!(breaks(&v));
	same!(returns(&v));
	same!(returns(&v[..2]));
	same!(both(&v));
	same!(both(&[1, 9]));
	same!(question(&["1", "", "2"]));
	same!(question(&["1", "x"]));
	same!(nested(&[vec![1, 0, 7], vec![2, 7]]));
	same!(nested(&[vec![1]]));
	same!(countdown(9));
	same!(while_returns(2));
	same!(while_returns(8));
	same!(drain([1, 2, 30].into()));
	same!(value());
	same!(only_returns(8));
	same!(carrier(1));
	same!(carrier(9));
	same!(question_and_break(&["1", "", "2"]));
	same!(question_and_break(&["1", "r"]));
	same!(question_and_break(&["1", "x"]));
	same!(try_while(0));
	same!(try_while(6));
	same!(try_while(u32::MAX));
	same!(moves_out(3));
	same!(chain(vec![0, 5, 6]));
	same!(labeled(&v));
	assert_eq!(block_on(before::awaits(&v)), block_on(after::awaits(&v)));
	let (mut a, mut b) = (vec![], vec![]);
	before::unit_loop(&mut a);
	after::unit_loop(&mut b);
	assert_eq!(a, b);
}
"#;

#[test]
fn rewritten_fixture_behaves_like_the_original() {
	let report = rewrite(INPUT, &Tree::default(), &Keep::default()).expect("fixture parses");
	assert_eq!(report.manual, Vec::new());
	let output = report.output.expect("fixture has loops");
	assert!(output.contains("// keep this comment"));
	assert!(output.contains("for _ in 0..1 {}"), "cfg(test) modules are left alone");

	let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
	let kernel = root.join("crates/continuum");
	let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("equivalence");
	fs::create_dir_all(dir.join("src")).unwrap();
	// The workspace lockfile: an offline resolve without one cannot pick a locked version that was yanked since.
	fs::copy(root.join("Cargo.lock"), dir.join("Cargo.lock")).unwrap();
	let manifest = format!(
		"[package]\nname = \"equivalence\"\nversion = \"0.0.0\"\nedition = \"2024\"\n[workspace]\n[dependencies]\ncontinuum-kernel = {{ path = {kernel:?} }}\n"
	);
	fs::write(dir.join("Cargo.toml"), manifest).unwrap();
	fs::write(dir.join("src/main.rs"), MAIN).unwrap();
	fs::write(dir.join("src/before.rs"), INPUT).unwrap();
	fs::write(dir.join("src/after.rs"), &output).unwrap();
	let status = Command::new(env!("CARGO"))
		.args(["run", "--quiet", "--offline"])
		.current_dir(&dir)
		.env("CARGO_TARGET_DIR", dir.join("target"))
		.status()
		.expect("cargo runs");
	assert!(status.success(), "rewritten code:\n{output}");
}

#[test]
fn unfaithful_rewrites_are_reported_instead() {
	let source = r#"
macro_rules! give_up { () => { return }; }
fn a(v: &[u32]) { 'outer: for x in v { for y in v { break 'outer; } } }
const fn b() { while false {} }
fn c(v: &[u32]) { for x in v { give_up!(); } }
fn d() { loop { tick(); } }
fn e(v: &[&str]) { let f = |s: &str| { for c in s.chars() { c.to_digit(10)?; } Some(()) }; }
fn g() { let mut name = String::new(); for x in 0..3 { name = wrap(name); } }
"#;
	let mut tree = Tree::default();
	tree.exiting_macros.extend(facts(source).exiting_macros);
	let report = rewrite(source, &tree, &Keep::default()).expect("parses");
	assert_eq!(report.converted, 0);
	assert!(report.output.is_none());
	let lines: Vec<usize> = report.manual.iter().map(|(line, _)| *line).collect();
	assert_eq!(lines, [3, 3, 4, 5, 6, 7, 8], "{:?}", report.manual);
}

#[test]
fn only_items_absent_from_non_test_builds_are_left_alone() {
	let source = r#"
#[cfg(any(target_os = "windows", test))]
fn a() { while false {} }
#[cfg(not(test))]
fn b() { while false {} }
#[cfg(all(test, unix))]
fn c() { while false {} }
#[cfg(any(test, all(unix, test)))]
fn d() { while false {} }
#[tokio::test]
async fn e() { while false {} }
"#;
	let report = rewrite(source, &Tree::default(), &Keep::default()).expect("parses");
	assert_eq!(report.converted, 2);
	let output = report.output.expect("loops outside test code");
	assert_eq!(output.matches("while false {}").count(), 3, "{output}");
}
