//! Rewrites Rust loop statements onto iterator adapters and
//! `continuum_kernel::unfold` by splicing the original text, so comments and
//! formatting survive. Loops it cannot rewrite faithfully are reported.

use std::{
	collections::{BTreeMap, BTreeSet},
	ops::Range,
	path::PathBuf,
};

mod analyze;

use analyze::{
	Binding, Exits, bindings, copy_expr, is_test, macro_exits, macro_has_loop, mentions, scan,
};
use proc_macro2::TokenStream;
use syn::{
	ext::IdentExt,
	spanned::Spanned,
	visit::{self, Visit},
};

const FLOW: &str = "std::ops::ControlFlow";

/// The outcome of rewriting one file.
pub struct Report {
	/// The new text, when at least one loop was rewritten.
	pub output:      Option<String>,
	pub converted:   usize,
	/// `(line, reason)` of every loop left unchanged.
	pub manual:      Vec<(usize, String)>,
	pub uses_kernel: bool,
}


/// What other files need to know about a file.
#[derive(Default)]
pub struct FileFacts {
	/// `macro_rules!` whose expansion can leave the surrounding block.
	pub exiting_macros: Vec<String>,
	/// Out-of-line modules that only exist under `cfg(test)`.
	pub test_modules:   Vec<TestModule>,
	/// Type aliases of `Result` and `Option`.
	pub aliases:        Vec<(String, Alias)>,
}

/// An out-of-line module declaration.
pub struct TestModule {
	/// The directories of the inline modules around it, then its name, or its
	/// `#[path]` target.
	pub path:     PathBuf,
	/// The outermost of these is a `#[path]`, which is relative to the declaring
	/// file's directory even where `mod x;` names a child of the file's stem.
	pub from_dir: bool,
}

/// A `type` that names a `Result` or an `Option`.
#[derive(Clone, PartialEq, Eq)]
pub enum Alias {
	/// Its first type parameter is the success type, so it can be replaced.
	Generic,
	/// `type Name = Result<T, E>`: the error type as written.
	Fixed(String),
}

/// What [`rewrite`] learned from the whole tree.
#[derive(Default)]
pub struct Tree {
	/// Every [`FileFacts::exiting_macros`].
	pub exiting_macros: BTreeSet<String>,
	/// Every alias name with all its definitions agreeing; `None` otherwise.
	pub aliases:        BTreeMap<String, Option<Alias>>,
}

impl Tree {
	pub fn alias(&mut self, name: String, alias: Alias) {
		self
			.aliases
			.entry(name)
			.and_modify(|known| {
				if known.as_ref() != Some(&alias) {
					*known = None;
				}
			})
			.or_insert(Some(alias));
	}
}

/// Functions of one file whose loops stay as written, because their rewrite
/// does not compile. `*` names every function.
#[derive(Default)]
pub struct Keep {
	/// No loop is rewritten.
	pub all:        BTreeSet<String>,
	/// No loop that awaits is rewritten.
	pub suspending: BTreeSet<String>,
}

impl Keep {
	fn holds(&self, function: &str, suspends: bool) -> bool {
		let named = |set: &BTreeSet<String>| set.contains("*") || set.contains(function);
		named(&self.all) || (suspends && named(&self.suspending))
	}
}

/// The type arguments of a path's last segment.
fn type_args(segment: &syn::PathSegment) -> Vec<&syn::Type> {
	let syn::PathArguments::AngleBracketed(args) = &segment.arguments else { return Vec::new() };
	args
		.args
		.iter()
		.filter_map(|arg| if let syn::GenericArgument::Type(ty) = arg { Some(ty) } else { None })
		.collect()
}

/// The target of a `#[path = "..."]`.
fn path_attribute(attrs: &[syn::Attribute]) -> Option<String> {
	attrs.iter().filter(|attr| attr.path().is_ident("path")).find_map(|attr| {
		let syn::Meta::NameValue(meta) = &attr.meta else { return None };
		let syn::Expr::Lit(syn::ExprLit { lit: syn::Lit::Str(target), .. }) = &meta.value else {
			return None;
		};
		Some(target.value())
	})
}

struct Facts<'s> {
	found:    FileFacts,
	src:      &'s str,
	/// Directories of the inline modules around the item being visited.
	inline:   Vec<String>,
	/// [`TestModule::from_dir`] of those modules.
	from_dir: bool,
	/// One of those modules only exists under `cfg(test)`.
	test:     bool,
}

impl<'ast> Visit<'ast> for Facts<'_> {
	fn visit_item_type(&mut self, item: &'ast syn::ItemType) {
		let syn::Type::Path(path) = &*item.ty else { return };
		let Some(last) = path.path.segments.last() else { return };
		if last.ident != "Result" {
			return;
		}
		let args = type_args(last);
		let first_param = item.generics.type_params().next();
		let alias = match (first_param, args.first()) {
			(Some(param), Some(syn::Type::Path(ok))) if ok.path.is_ident(&param.ident) => Alias::Generic,
			(None, _) if args.len() == 2 => Alias::Fixed(self.src[range(args[1])].to_owned()),
			_ => return,
		};
		self.found.aliases.push((item.ident.to_string(), alias));
	}

	fn visit_item_macro(&mut self, item: &'ast syn::ItemMacro) {
		if let Some(name) = &item.ident
			&& macro_exits(&item.mac.tokens)
		{
			self.found.exiting_macros.push(name.to_string());
		}
	}

	fn visit_item_mod(&mut self, item: &'ast syn::ItemMod) {
		let test = self.test || is_test(&item.attrs);
		let target = path_attribute(&item.attrs);
		let from_dir = self.from_dir || (self.inline.is_empty() && target.is_some());
		self.inline.push(target.unwrap_or_else(|| item.ident.unraw().to_string()));
		if item.content.is_none() && test {
			let path = self.inline.iter().collect();
			self.found.test_modules.push(TestModule { path, from_dir });
		}
		let outer_test = std::mem::replace(&mut self.test, test);
		let outer_from_dir = std::mem::replace(&mut self.from_dir, from_dir);
		visit::visit_item_mod(self, item);
		self.test = outer_test;
		self.from_dir = outer_from_dir;
		self.inline.pop();
	}
}

/// Collects [`FileFacts`]; a file that does not parse has none.
pub fn facts(source: &str) -> FileFacts {
	let body = source.strip_prefix('\u{feff}').unwrap_or(source);
	let Ok(file) = syn::parse_file(body) else { return FileFacts::default() };
	let skipped = file.shebang.as_ref().map_or(0, String::len);
	let mut facts = Facts {
		found:    FileFacts::default(),
		src:      &body[skipped..],
		inline:   Vec::new(),
		from_dir: false,
		test:     false,
	};
	facts.visit_file(&file);
	facts.found
}

/// Rewrites every loop of `source` that can be rewritten faithfully.
/// `tree` holds the [`facts`] of the whole tree.
pub fn rewrite(source: &str, tree: &Tree, keep: &Keep) -> syn::Result<Report> {
	// `parse_file` drops the BOM and the shebang line before assigning spans.
	let body = source.strip_prefix('\u{feff}').unwrap_or(source);
	let file = syn::parse_file(body)?;
	let skipped = file.shebang.as_ref().map_or(0, String::len);
	let mut rewriter = Rewriter {
		src:       &body[skipped..],
		hidden:    &tree.exiting_macros,
		aliases:   &tree.aliases,
		keep,
		edits:     Vec::new(),
		ctx:       Ctx::default(),
		func:      Func::default(),
		scope:     Vec::new(),
		converted: 0,
		manual:    Vec::new(),
		kernel:    false,
	};
	if !is_test(&file.attrs) {
		rewriter.visit_file(&file);
	}
	let Rewriter { src, edits, converted, mut manual, kernel, .. } = rewriter;
	manual.sort();
	let output = if converted == 0 {
		None
	} else {
		let mut out = source[..source.len() - src.len()].to_owned();
		out.push_str(&splice(src, 0..src.len(), edits));
		// Never write a file the parser rejects.
		syn::parse_file(&out)?;
		Some(out)
	};
	Ok(Report { output, converted, manual, uses_kernel: kernel })
}

#[derive(Debug)]
struct Edit {
	range: Range<usize>,
	text:  String,
}

/// `src[range]` with the non-overlapping `edits` inside it applied.
fn splice(src: &str, range: Range<usize>, mut edits: Vec<Edit>) -> String {
	edits.sort_by_key(|edit| (edit.range.start, edit.range.end));
	let mut out = String::with_capacity(range.len());
	let end = edits.into_iter().fold(range.start, |cursor, edit| {
		out.push_str(&src[cursor..edit.range.start]);
		out.push_str(&edit.text);
		edit.range.end
	});
	out.push_str(&src[end..range.end]);
	out
}

/// How an expression that leaves the current closure is written.
#[derive(Clone)]
enum Exit {
	/// The value is replaced: `return Break(None)`.
	Fixed(String),
	/// The value is kept inside a wrapper.
	Wrap(String, String),
}

impl Exit {
	fn apply(&self, value: Option<&str>) -> String {
		match self {
			Self::Fixed(text) => text.clone(),
			Self::Wrap(prefix, suffix) => format!("return {prefix}{}{suffix}", value.unwrap_or("()")),
		}
	}
}

/// How `return`, `break` and `continue` are written at the current position.
/// `None` keeps the source text.
#[derive(Clone, Default)]
struct Ctx {
	ret:  Option<Exit>,
	brk:  Option<Exit>,
	cont: Option<String>,
	/// The rewritten loop's label, whose `break` and `continue` are its own.
	label: Option<String>,
}

impl Ctx {
	/// Whether a `break` or `continue` with `label` targets the rewritten loop.
	fn owns(&self, label: Option<&syn::Lifetime>) -> bool {
		label.is_none_or(|label| self.label.as_ref().is_some_and(|own| label.ident == own))
	}

	fn returning(&self, value: &str) -> String {
		self.ret.as_ref().map_or_else(|| format!("return {value}"), |exit| exit.apply(Some(value)))
	}
}

/// The function, closure or block that `return` and `?` leave.
#[derive(Clone, Default)]
struct Func {
	/// The named function; closures and async blocks keep it.
	name:     String,
	output:   Option<syn::Type>,
	is_const: bool,
}

fn opening(wrapper: &str) -> String {
	if wrapper.is_empty() { String::new() } else { format!("{wrapper}(") }
}

const fn closing(wrapper: &str) -> &'static str {
	if wrapper.is_empty() { "" } else { ")" }
}

fn wrap(wrapper: &str, value: &str) -> String {
	format!("{}{value}{}", opening(wrapper), closing(wrapper))
}

/// What a convertible loop needs from its rewrite.
struct Plan {
	label:       Option<String>,
	has_break:   bool,
	break_value: bool,
	has_return:  bool,
	/// `?` or a failing macro: the closure answers in a `Result` or `Option`.
	question:    bool,
	/// The loop awaits: the closure is async.
	suspends:    bool,
	/// The `return` value evaluated after the loop.
	returned:    Option<String>,
	/// The `break` value evaluated after the loop.
	broken:      Option<String>,
	position:    Position,
	indent:      String,
}

impl Plan {
	/// `;` ends a statement the source left open.
	const fn end(&self) -> &'static str {
		if matches!(self.position, Position::Statement { semi: false, .. }) { ";" } else { "" }
	}

	const fn try_mark(&self) -> &'static str {
		if self.question { "?" } else { "" }
	}

	/// The kernel call that repeats `closure` until it stops.
	fn repeat(&self, closure: &str) -> String {
		if self.suspends {
			format!("continuum_kernel::unfold_async({closure}).await{}", self.try_mark())
		} else if self.question {
			format!("continuum_kernel::try_unfold({closure})?")
		} else {
			format!("continuum_kernel::unfold({closure})")
		}
	}
}

/// Where a loop expression sits.
#[derive(Clone, Copy)]
enum Position {
	Value,
	Statement { semi: bool, tail: bool },
}

#[derive(Clone, Copy)]
enum Loop<'ast> {
	For(&'ast syn::ExprForLoop),
	While(&'ast syn::ExprWhile),
	Endless(&'ast syn::ExprLoop),
}

impl<'ast> Loop<'ast> {
	const fn of(expr: &'ast syn::Expr) -> Option<Self> {
		match expr {
			syn::Expr::ForLoop(e) => Some(Self::For(e)),
			syn::Expr::While(e) => Some(Self::While(e)),
			syn::Expr::Loop(e) => Some(Self::Endless(e)),
			_ => None,
		}
	}

	const fn body(self) -> &'ast syn::Block {
		match self {
			Self::For(e) => &e.body,
			Self::While(e) => &e.body,
			Self::Endless(e) => &e.body,
		}
	}

	const fn label(self) -> Option<&'ast syn::Label> {
		match self {
			Self::For(e) => e.label.as_ref(),
			Self::While(e) => e.label.as_ref(),
			Self::Endless(e) => e.label.as_ref(),
		}
	}

	fn keyword(self) -> proc_macro2::Span {
		match self {
			Self::For(e) => e.for_token.span,
			Self::While(e) => e.while_token.span,
			Self::Endless(e) => e.loop_token.span,
		}
	}
}

struct Rewriter<'s> {
	src:       &'s str,
	hidden:    &'s BTreeSet<String>,
	aliases:   &'s BTreeMap<String, Option<Alias>>,
	keep:      &'s Keep,
	edits:     Vec<Edit>,
	ctx:       Ctx,
	func:      Func,
	scope:     Vec<Binding>,
	converted: usize,
	manual:    Vec<(usize, String)>,
	kernel:    bool,
}

fn range(node: &impl Spanned) -> Range<usize> {
	node.span().byte_range()
}

fn diverges(block: &syn::Block) -> bool {
	matches!(
		block.stmts.last(),
		Some(syn::Stmt::Expr(syn::Expr::Break(_) | syn::Expr::Continue(_) | syn::Expr::Return(_), _))
	)
}

/// Methods that return an `Iterator` themselves.
const SOURCES: [&str; 26] = [
	"iter",
	"iter_mut",
	"into_iter",
	"chars",
	"char_indices",
	"bytes",
	"lines",
	"split",
	"splitn",
	"rsplit",
	"rsplitn",
	"split_inclusive",
	"split_terminator",
	"split_whitespace",
	"split_ascii_whitespace",
	"windows",
	"chunks",
	"chunks_mut",
	"chunks_exact",
	"chunks_exact_mut",
	"keys",
	"values",
	"values_mut",
	"into_keys",
	"into_values",
	"drain",
];

/// Adapters that are iterators when their receiver is, with their arity (they
/// share names with `Option` methods).
const ADAPTERS: [(&str, usize); 14] = [
	("enumerate", 0),
	("rev", 0),
	("cloned", 0),
	("copied", 0),
	("peekable", 0),
	("zip", 1),
	("map", 1),
	("filter", 1),
	("filter_map", 1),
	("flat_map", 1),
	("skip", 1),
	("take", 1),
	("chain", 1),
	("step_by", 1),
];

fn is_iterator(expr: &syn::Expr) -> bool {
	match expr {
		syn::Expr::Range(_) => true,
		syn::Expr::Paren(inner) => is_iterator(&inner.expr),
		syn::Expr::MethodCall(call) => {
			let name = call.method.to_string();
			// `split()` without a pattern is `BytesMut::split`, not an iterator.
			(SOURCES.contains(&name.as_str()) && (name != "split" || !call.args.is_empty()))
				|| (ADAPTERS.contains(&(name.as_str(), call.args.len())) && is_iterator(&call.receiver))
		},
		_ => false,
	}
}

impl<'ast> Rewriter<'_> {
	/// Runs `visit` and returns the edits it made instead of keeping them.
	fn capture(&mut self, visit: impl FnOnce(&mut Self)) -> Vec<Edit> {
		let kept = std::mem::take(&mut self.edits);
		visit(self);
		std::mem::replace(&mut self.edits, kept)
	}

	fn render(&mut self, range: Range<usize>, visit: impl FnOnce(&mut Self)) -> String {
		let edits = self.capture(visit);
		splice(self.src, range, edits)
	}

	fn expr_text(&mut self, expr: &'ast syn::Expr) -> String {
		self.render(range(expr), |this| this.visit_expr(expr))
	}

	fn indent_of(&self, offset: usize) -> &str {
		let line = &self.src[self.src[..offset].rfind('\n').map_or(0, |at| at + 1)..offset];
		&line[..line.len() - line.trim_start().len()]
	}

	/// The loop body with its own exits rewritten, `head` after `{` and `tail`
	/// as the closure's value before `}`.
	fn body(&mut self, body: &'ast syn::Block, ctx: Ctx, head: &str, tail: Option<&str>) -> String {
		let open = body.brace_token.span.open().byte_range();
		let close = body.brace_token.span.close().byte_range();
		let outer = std::mem::replace(&mut self.ctx, ctx);
		let mut edits = self.capture(|this| this.visit_block(body));
		self.ctx = outer;
		let tail = tail.filter(|_| !diverges(body));
		// A final `x += 1` needs a `;` once a value follows it.
		if tail.is_some()
			&& let Some(syn::Stmt::Expr(last, None)) = body.stmts.last()
			&& !matches!(
				last,
				syn::Expr::If(_)
					| syn::Expr::Match(_)
					| syn::Expr::Block(_)
					| syn::Expr::Unsafe(_)
					| syn::Expr::ForLoop(_)
					| syn::Expr::While(_)
					| syn::Expr::Loop(_)
			) {
			let at = range(last).end;
			edits.push(Edit { range: at..at, text: ";".to_owned() });
		}
		if head.is_empty() && tail.is_none() {
			return splice(self.src, open.start..close.end, edits);
		}
		let indent = self.indent_of(close.start).to_owned();
		let inner = splice(self.src, open.end..close.start, edits);
		let mut out = format!("{{{head}{}", inner.trim_end());
		if let Some(tail) = tail {
			out.push_str(&format!("\n{indent}\t{tail}"));
		}
		out.push_str(&format!("\n{indent}}}"));
		out
	}

	/// The wrapper (`Ok` or `Some`) and the closure return type, around the
	/// success type `value`, that let `?` work unchanged.
	fn try_shape(&self, value: &str) -> Option<(&'static str, String)> {
		let ty = self.func.output.as_ref()?;
		let syn::Type::Path(path) = ty else { return None };
		let last = path.path.segments.last()?;
		let name = last.ident.to_string();
		let alias = self.aliases.get(&name).and_then(Option::as_ref);
		let wrapper = if name == "Option" {
			"Some"
		} else if name.ends_with("Result") || alias.is_some() {
			"Ok"
		} else {
			return None;
		};
		let whole = range(ty);
		let text = if let Some(first) = type_args(last).first() {
			// A fixed alias with arguments hides where its success type goes.
			if matches!(alias, Some(Alias::Fixed(_))) && !name.ends_with("Result") {
				return None;
			}
			let first = range(*first);
			format!("{}{value}{}", &self.src[whole.start..first.start], &self.src[first.end..whole.end])
		} else if path.path.segments.iter().any(|segment| segment.ident == "fmt") {
			format!("Result<{value}, std::fmt::Error>")
		} else if let Some(Alias::Fixed(error)) = alias {
			format!("std::result::Result<{value}, {error}>")
		} else {
			return None;
		};
		Some((wrapper, text))
	}

	/// The loop's exits, with what its condition contributes.
	fn exits(&self, node: Loop<'ast>) -> (Exits<'ast>, bool) {
		let label = node.label().map(|label| label.name.ident.to_string());
		let mut exits = scan(node.body(), self.hidden, label.as_deref());
		let mut leaving = false;
		if let Loop::While(e) = node {
			let condition = scan(&*e.cond, self.hidden, None);
			leaving = condition.breaks || condition.returns || condition.jumps_out;
			exits.question |= condition.question;
			exits.suspends |= condition.suspends;
			exits.yields |= condition.yields;
			if exits.hidden_macro.is_none() {
				exits.hidden_macro = condition.hidden_macro;
			}
		}
		(exits, leaving)
	}

	/// Why the loop cannot be rewritten, if it cannot.
	fn obstacle(&self, node: Loop<'ast>, exits: &Exits<'ast>, leaving: bool) -> Option<String> {
		let reason = if self.keep.holds(&self.func.name, exits.suspends) {
			"does not compile when rewritten"
		} else if self.func.is_const {
			"inside a const fn or const item"
		} else if exits.jumps_out {
			"jumps to an outer label"
		} else if exits.yields {
			"yields inside the loop"
		} else if let Some(name) = &exits.hidden_macro {
			return Some(format!("macro `{name}!` may leave the loop"));
		} else if leaving {
			"condition leaves the loop"
		} else if exits.question && self.try_shape("()").is_none() {
			"`?` without a declared Result or Option return type"
		} else if matches!(node, Loop::Endless(_))
			&& !exits.breaks
			&& !exits.returns
			&& !exits.question
			&& !exits.suspends
		{
			"diverging loop without break or return"
		} else {
			return self.moved_binding(node, exits);
		};
		Some(reason.to_owned())
	}

	/// Names bound inside the loop: by its pattern, condition or body.
	fn locals(node: Loop<'ast>) -> BTreeSet<String> {
		let mut names = bindings(node.body());
		let mut bound = Vec::new();
		match node {
			Loop::For(e) => analyze::bind(&e.pat, false, &mut bound),
			Loop::While(e) => analyze::bind_lets(&e.cond, &mut bound),
			Loop::Endless(_) => {},
		}
		names.extend(bound.into_iter().map(|binding| binding.name));
		names
	}

	/// The variable from around the loop that `name` refers to.
	fn outer(&self, locals: &BTreeSet<String>, name: &str) -> Option<&Binding> {
		if locals.contains(name) {
			return None;
		}
		self.scope.iter().rev().find(|binding| binding.name == name)
	}

	/// An exit value that the `FnMut` closure cannot produce, because it takes
	/// a variable from around the loop, is evaluated after the loop instead.
	/// `Ok` carries that value's expression; `Err` names a variable that is
	/// moved where deferring is impossible.
	fn deferred(
		&self,
		locals: &BTreeSet<String>,
		values: &[&'ast syn::Expr],
		nested: bool,
	) -> Result<Option<&'ast syn::Expr>, String> {
		let owned = |name: &str| self.outer(locals, name).is_some_and(|binding| !binding.copy);
		let moved = values
			.iter()
			.find_map(|value| analyze::moved(value).into_iter().find(|name| owned(name)));
		let takes = moved.is_some()
			|| values.iter().any(|value| {
				let text = &self.src[range(*value)];
				self.scope.iter().any(|b| !b.copy && owned(&b.name) && mentions(text, &b.name))
			});
		let Some(first) = values.first().filter(|_| takes) else { return Ok(None) };
		let text = &self.src[range(*first)];
		let movable = !nested
			&& values.iter().all(|value| &self.src[range(*value)] == text)
			&& !locals.iter().any(|name| mentions(text, name));
		match moved {
			_ if movable => Ok(Some(*first)),
			Some(name) => Err(name),
			None => Ok(None),
		}
	}

	/// An `FnMut` closure cannot move a variable it captured.
	fn moved_binding(&self, node: Loop<'ast>, exits: &Exits<'ast>) -> Option<String> {
		let locals = Self::locals(node);
		let taken = self
			.deferred(&locals, &exits.returned, exits.nested_returns)
			.and_then(|_| self.deferred(&locals, &exits.broken, false));
		if let Err(name) = taken {
			return Some(format!("break or return moves `{name}` out of the closure"));
		}
		exits.assigns.iter().find_map(|(name, value)| {
			let binding = self.outer(&locals, name)?;
			if binding.deferred {
				Some(format!("initializes `{name}` inside the loop"))
			} else if !binding.copy && value.is_some_and(|value| analyze::moved(value).contains(name)) {
				Some(format!("reassigns `{name}` by moving it"))
			} else {
				None
			}
		})
	}

	fn rewrite_loop(&mut self, expr: &'ast syn::Expr, node: Loop<'ast>, position: Position) {
		let (exits, leaving) = self.exits(node);
		let mark = self.scope.len();
		if let Some(reason) = self.obstacle(node, &exits, leaving) {
			self.manual.push((node.keyword().start().line, reason));
			let inner = Ctx { ret: self.ctx.ret.clone(), ..Ctx::default() };
			match node {
				Loop::For(e) => {
					self.visit_expr(&e.expr);
					self.bind_for(e);
				},
				Loop::While(e) => self.visit_expr(&e.cond),
				Loop::Endless(_) => {},
			}
			let outer = std::mem::replace(&mut self.ctx, inner);
			self.visit_block(node.body());
			self.ctx = outer;
		} else {
			let plan = self.plan(node, exits, position);
			let text = match node {
				Loop::For(e) => self.for_loop(e, plan),
				Loop::While(e) => self.while_loop(e, plan),
				Loop::Endless(e) => self.endless_loop(e, plan),
			};
			self.converted += 1;
			let start = node.label().map_or_else(
				|| node.keyword().byte_range().start,
				|label| label.name.apostrophe.byte_range().start,
			);
			let end = node.body().brace_token.span.close().byte_range().end;
			debug_assert!(range(expr).end == end);
			self.edits.push(Edit { range: start..end, text });
		}
		self.scope.truncate(mark);
	}

	fn plan(&mut self, node: Loop<'ast>, exits: Exits<'ast>, position: Position) -> Plan {
		let locals = Self::locals(node);
		let returned = self.deferred(&locals, &exits.returned, exits.nested_returns);
		let broken = self.deferred(&locals, &exits.broken, false);
		let returned = returned.ok().flatten().map(|value| self.expr_text(value));
		let broken = broken.ok().flatten().map(|value| self.expr_text(value));
		let shape = exits.question.then(|| self.try_shape("_").expect("checked by `obstacle`"));
		if shape.is_some() || exits.suspends {
			self.kernel = true;
		}
		Plan {
			label: node.label().map(|label| label.name.ident.to_string()),
			has_break: exits.breaks,
			break_value: exits.break_value,
			has_return: exits.returns,
			question: exits.question,
			suspends: exits.suspends,
			returned,
			broken,
			position,
			indent: self.indent_of(node.keyword().byte_range().start).to_owned(),
		}
	}

	fn bind_for(&mut self, e: &'ast syn::ExprForLoop) {
		let copy = matches!(&*e.expr, syn::Expr::Range(_));
		self.bind(&e.pat, copy);
	}

	/// The closure head `[async ]|pattern|[ -> Type]` and the wrapper of its
	/// values, for a step that answers `flow`.
	fn step(&self, plan: &Plan, pattern: &str, flow: &str) -> (String, &'static str) {
		let asynchronous = if plan.suspends { "async " } else { "" };
		let (wrapper, output) = if plan.question {
			let (wrapper, output) = self.try_shape(flow).expect("checked by `obstacle`");
			(wrapper, format!(" -> {output}"))
		} else {
			("", String::new())
		};
		(format!("{asynchronous}|{pattern}|{output}"), wrapper)
	}

	fn for_loop(&mut self, e: &'ast syn::ExprForLoop, plan: Plan) -> String {
		let source = self.expr_text(&e.expr);
		let iterator = match &*e.expr {
			syn::Expr::Range(_) => format!("({source})"),
			expr if is_iterator(expr) => source.clone(),
			_ => format!("IntoIterator::into_iter({source})"),
		};
		let pattern = &self.src[range(&*e.pat)];
		let pattern = if matches!(&*e.pat, syn::Pat::Or(_)) {
			format!("({pattern})")
		} else {
			pattern.to_owned()
		};
		self.bind_for(e);
		let end = plan.end();
		let leaves = plan.has_break || plan.has_return;

		if !leaves && !plan.question {
			let ctx = Ctx { cont: Some("return".to_owned()), label: plan.label.clone(), ..Ctx::default() };
			let body = self.body(&e.body, ctx, "", None);
			if plan.suspends {
				// The kernel takes any `IntoIterator`.
				let items = if matches!(&*e.expr, syn::Expr::Range(_)) { iterator } else { source };
				return format!("continuum_kernel::for_each_async({items}, async |{pattern}| {body}).await{end}");
			}
			return format!("{iterator}.for_each(|{pattern}| {body}){end}");
		}
		if !leaves && !plan.suspends {
			let (wrapper, output) = self.try_shape("()").expect("checked by `obstacle`");
			let value = format!("{wrapper}(())");
			let ctx = Ctx {
				cont: Some(format!("return {value}")),
				label: plan.label.clone(),
				..Ctx::default()
			};
			let body = self.body(&e.body, ctx, "", Some(&value));
			return format!("{iterator}.try_for_each(|{pattern}| -> {output} {body})?{end}");
		}

		let flow = if leaves { format!("{FLOW}<_>") } else { format!("{FLOW}<()>") };
		let (head, wrapper) = self.step(&plan, &pattern, &flow);
		let wrapped = |value: String| wrap(wrapper, &value);
		let next = wrapped(format!("{FLOW}::Continue(())"));
		let brk = Exit::Fixed(format!(
			"return {}",
			wrapped(if plan.has_return {
				format!("{FLOW}::Break(None)")
			} else {
				format!("{FLOW}::Break(())")
			})
		));
		let ret = if plan.returned.is_some() {
			let payload = if plan.has_break { "Some(())" } else { "()" };
			Exit::Fixed(format!("return {}", wrapped(format!("{FLOW}::Break({payload})"))))
		} else {
			let (open, close) = if plan.has_break { ("Some(", ")") } else { ("", "") };
			Exit::Wrap(
				format!("{}{FLOW}::Break({open}", opening(wrapper)),
				format!("{close}){}", closing(wrapper)),
			)
		};
		let ctx = Ctx {
			cont: Some(format!("return {next}")),
			brk: Some(brk),
			ret: Some(ret),
			label: plan.label.clone(),
		};
		let body = self.body(&e.body, ctx, "", Some(&next));
		let call = if plan.suspends {
			let items = if matches!(&*e.expr, syn::Expr::Range(_)) { iterator } else { source };
			format!("continuum_kernel::each_async({items}, {head} {body}).await{}", plan.try_mark())
		} else if plan.question {
			format!("continuum_kernel::try_each({iterator}, {head} {body})?")
		} else {
			format!("{iterator}.try_for_each({head} {body})")
		};
		if plan.has_return {
			let caught = match (&plan.returned, plan.has_break) {
				(Some(_), true) => "Break(Some(()))",
				(Some(_), false) => "Break(())",
				(None, true) => "Break(Some(value))",
				(None, false) => "Break(value)",
			};
			return self.if_returned(caught, &call, &plan);
		}
		match plan.position {
			Position::Value => format!("{{ let _ = {call}; }}"),
			Position::Statement { .. } => format!("let _ = {call}{end}"),
		}
	}

	fn if_returned(&self, caught: &str, call: &str, plan: &Plan) -> String {
		let indent = &plan.indent;
		let leave = self.ctx.returning(plan.returned.as_deref().unwrap_or("value"));
		format!("if let {FLOW}::{caught} = {call} {{\n{indent}\t{leave};\n{indent}}}")
	}

	fn while_loop(&mut self, e: &'ast syn::ExprWhile, plan: Plan) -> String {
		let indent = plan.indent.clone();
		// Without failures or awaits, `unfold` needs no more than an `Option`.
		let plain = !plan.question && !plan.suspends;
		let done = if plan.has_return { format!("{FLOW}::Continue(())") } else { "()".to_owned() };
		let flow = if plan.has_return {
			format!("{FLOW}<{FLOW}<_, _>>")
		} else {
			format!("{FLOW}<_>")
		};
		let (head_text, wrapper) = self.step(&plan, "", &flow);
		let (next, stop) = if plain {
			("None".to_owned(), format!("Some({done})"))
		} else {
			(
				wrap(wrapper, &format!("{FLOW}::Continue(())")),
				wrap(wrapper, &format!("{FLOW}::Break({done})")),
			)
		};
		let brk = Exit::Fixed(format!("return {stop}"));
		let ret = plan.has_return.then(|| {
			let (mut open, mut close) = if plain {
				("Some(".to_owned(), ")".to_owned())
			} else {
				(format!("{}{FLOW}::Break(", opening(wrapper)), format!("){}", closing(wrapper)))
			};
			if plan.returned.is_some() {
				return Exit::Fixed(format!("return {open}{FLOW}::Break(()){close}"));
			}
			open.push_str(FLOW);
			open.push_str("::Break(");
			close.insert(0, ')');
			Exit::Wrap(open, close)
		});
		let ctx = Ctx {
			cont: Some(format!("return {next}")),
			brk: Some(brk),
			ret,
			label: plan.label.clone(),
		};
		let closure = match &*e.cond {
			syn::Expr::Let(binding) => {
				let scrutinee = self.expr_text(&binding.expr);
				let pattern = self.src[range(&*binding.pat)].to_owned();
				self.bind(&binding.pat, false);
				let body = self.body(&e.body, ctx, "", Some(&next));
				let matched = format!(
					"match {scrutinee} {{\n{indent}\t{pattern} => {body}\n{indent}\t_ => {stop},\n{indent}}}"
				);
				if plain {
					format!("|| {matched}")
				} else {
					format!("{head_text} {{ {matched} }}")
				}
			},
			cond if analyze::has_let(cond) => {
				let condition = self.expr_text(cond);
				let body = self.body(&e.body, ctx, "", Some(&next));
				format!(
					"{head_text} {{\n{indent}\tif {condition} {body} else {{\n{indent}\t\t{stop}\n{indent}\t}}\n{indent}}}"
				)
			},
			cond => {
				let condition = self.expr_text(cond);
				let head = format!("\n{indent}\tif !({condition}) {{\n{indent}\t\treturn {stop};\n{indent}\t}}");
				format!("{head_text} {}", self.body(&e.body, ctx, &head, Some(&next)))
			},
		};
		self.kernel = true;
		let call = plan.repeat(&closure);
		if plan.has_return {
			let caught = if plan.returned.is_some() { "Break(())" } else { "Break(value)" };
			return self.if_returned(caught, &call, &plan);
		}
		format!("{call}{}", plan.end())
	}

	fn endless_loop(&mut self, e: &'ast syn::ExprLoop, plan: Plan) -> String {
		let indent = plan.indent.clone();
		let plain = !plan.question && !plan.suspends;
		let both = plan.has_break && plan.has_return;
		let flow = if both {
			format!("{FLOW}<{FLOW}<_, _>>")
		} else if plan.has_break || plan.has_return {
			format!("{FLOW}<_>")
		} else {
			format!("{FLOW}<std::convert::Infallible>")
		};
		let (mut head, wrapper) = self.step(&plan, "", &flow);
		if !plan.question && !plan.has_break && !plan.has_return {
			head.push_str(&format!(" -> {flow}"));
		}
		let next = if plain {
			"None".to_owned()
		} else {
			wrap(wrapper, &format!("{FLOW}::Continue(())"))
		};
		let (open, close) = if plain {
			("Some(".to_owned(), ")".to_owned())
		} else {
			(format!("{}{FLOW}::Break(", opening(wrapper)), format!("){}", closing(wrapper)))
		};
		let exit = |variant: &str, deferred: &Option<String>| {
			let inner = |value: &str| {
				if both { format!("{FLOW}::{variant}({value})") } else { value.to_owned() }
			};
			if deferred.is_some() {
				Exit::Fixed(format!("return {open}{}{close}", inner("()")))
			} else if both {
				Exit::Wrap(format!("{open}{FLOW}::{variant}("), format!("){close}"))
			} else {
				Exit::Wrap(open.clone(), close.clone())
			}
		};
		let ctx = Ctx {
			cont: Some(format!("return {next}")),
			brk: plan.has_break.then(|| exit("Continue", &plan.broken)),
			ret: plan.has_return.then(|| exit("Break", &plan.returned)),
			label: plan.label.clone(),
		};
		let body = self.body(&e.body, ctx, "", Some(&next));
		let call = if plain {
			self.kernel = true;
			format!("continuum_kernel::unfold(|| {body})")
		} else {
			plan.repeat(&format!("{head} {body}"))
		};
		let returned = plan.returned.as_deref();
		let text = if both {
			let (bound, value) = match &plan.broken {
				Some(broken) => ("()", broken.as_str()),
				None => ("value", "value"),
			};
			let leave = self.ctx.returning(returned.unwrap_or("value"));
			let pattern = if returned.is_some() { "()" } else { "value" };
			format!(
				"match {call} {{\n{indent}\t{FLOW}::Continue({bound}) => {value},\n{indent}\t{FLOW}::Break({pattern}) => {leave},\n{indent}}}"
			)
		} else if let Some(value) = returned {
			format!("{{\n{indent}\t{call};\n{indent}\t{}\n{indent}}}", self.ctx.returning(value))
		} else if plan.has_return {
			self.ctx.returning(&call)
		} else if let Some(value) = &plan.broken {
			format!("{{\n{indent}\t{call};\n{indent}\t{value}\n{indent}}}")
		} else if plan.has_break {
			call
		} else {
			format!("match {call} {{}}")
		};
		// A tail loop whose `break` carries a value is the block's value.
		match plan.position {
			Position::Statement { semi: false, tail } if !(tail && plan.break_value) => {
				format!("{text};")
			},
			_ => text,
		}
	}

	fn bind(&mut self, pat: &syn::Pat, copy: bool) {
		analyze::bind(pat, copy, &mut self.scope);
	}

	fn function(&mut self, sig: &'ast syn::Signature, attrs: &[syn::Attribute], block: &'ast syn::Block) {
		if is_test(attrs) {
			return;
		}
		let func = Func {
			name:     sig.ident.to_string(),
			output:   match &sig.output {
				syn::ReturnType::Type(_, ty) => Some((**ty).clone()),
				syn::ReturnType::Default => None,
			},
			is_const: sig.constness.is_some(),
		};
		let func = std::mem::replace(&mut self.func, func);
		let ctx = std::mem::take(&mut self.ctx);
		let scope = std::mem::take(&mut self.scope);
		sig.inputs.iter().for_each(|input| match input {
			syn::FnArg::Typed(typed) => self.bind(&typed.pat, analyze::copy_type(&typed.ty)),
			syn::FnArg::Receiver(receiver) => self.scope.push(Binding {
				name:     "self".to_owned(),
				copy:     receiver.reference.is_some() || matches!(&*receiver.ty, syn::Type::Reference(_)),
				deferred: false,
			}),
		});
		self.visit_block(block);
		self.func = func;
		self.ctx = ctx;
		self.scope = scope;
	}

	fn constant(&mut self, visit: impl FnOnce(&mut Self)) {
		let name = self.func.name.clone();
		let func = std::mem::replace(&mut self.func, Func { name, output: None, is_const: true });
		visit(self);
		self.func = func;
	}

	fn macro_loops(&mut self, tokens: &TokenStream) {
		if let Some(span) = macro_has_loop(tokens) {
			self.manual.push((span.start().line, "loop inside a macro".to_owned()));
		}
	}
}

impl<'ast> Visit<'ast> for Rewriter<'_> {
	fn visit_item_mod(&mut self, item: &'ast syn::ItemMod) {
		if !is_test(&item.attrs) {
			visit::visit_item_mod(self, item);
		}
	}

	fn visit_item_impl(&mut self, item: &'ast syn::ItemImpl) {
		if !is_test(&item.attrs) {
			visit::visit_item_impl(self, item);
		}
	}

	fn visit_item_fn(&mut self, item: &'ast syn::ItemFn) {
		self.function(&item.sig, &item.attrs, &item.block);
	}

	fn visit_impl_item_fn(&mut self, item: &'ast syn::ImplItemFn) {
		self.function(&item.sig, &item.attrs, &item.block);
	}

	fn visit_trait_item_fn(&mut self, item: &'ast syn::TraitItemFn) {
		if let Some(block) = &item.default {
			self.function(&item.sig, &item.attrs, block);
		}
	}

	fn visit_item_const(&mut self, item: &'ast syn::ItemConst) {
		if !is_test(&item.attrs) {
			self.constant(|this| visit::visit_item_const(this, item));
		}
	}

	fn visit_item_static(&mut self, item: &'ast syn::ItemStatic) {
		self.constant(|this| visit::visit_item_static(this, item));
	}

	fn visit_expr_const(&mut self, expr: &'ast syn::ExprConst) {
		self.constant(|this| visit::visit_expr_const(this, expr));
	}

	fn visit_expr_closure(&mut self, closure: &'ast syn::ExprClosure) {
		let output = match &closure.output {
			syn::ReturnType::Type(_, ty) => Some((**ty).clone()),
			syn::ReturnType::Default => None,
		};
		let is_const = self.func.is_const;
		let name = self.func.name.clone();
		let func = std::mem::replace(&mut self.func, Func { name, output, is_const });
		let ctx = std::mem::take(&mut self.ctx);
		let mark = self.scope.len();
		closure.inputs.iter().for_each(|input| match input {
			syn::Pat::Type(typed) => self.bind(&typed.pat, analyze::copy_type(&typed.ty)),
			pat => self.bind(pat, false),
		});
		self.visit_expr(&closure.body);
		self.scope.truncate(mark);
		self.func = func;
		self.ctx = ctx;
	}

	fn visit_expr_async(&mut self, expr: &'ast syn::ExprAsync) {
		let name = self.func.name.clone();
		let func = std::mem::replace(&mut self.func, Func { name, ..Func::default() });
		let ctx = std::mem::take(&mut self.ctx);
		self.visit_block(&expr.block);
		self.func = func;
		self.ctx = ctx;
	}

	fn visit_block(&mut self, block: &'ast syn::Block) {
		let mark = self.scope.len();
		block.stmts.iter().enumerate().for_each(|(index, stmt)| match stmt {
			syn::Stmt::Expr(expr, semi) if Loop::of(expr).is_some() => {
				let position = Position::Statement { semi: semi.is_some(), tail: index + 1 == block.stmts.len() };
				self.rewrite_loop(expr, Loop::of(expr).expect("matched above"), position);
			},
			syn::Stmt::Local(local) => {
				if let Some(init) = &local.init {
					self.visit_expr(&init.expr);
					if let Some((_, diverge)) = &init.diverge {
						self.visit_expr(diverge);
					}
				}
				match (&local.pat, &local.init) {
					(syn::Pat::Type(typed), Some(_)) => self.bind(&typed.pat, analyze::copy_type(&typed.ty)),
					(pat, Some(init)) => self.bind(pat, copy_expr(&init.expr)),
					(pat, None) => {
						let first = self.scope.len();
						self.bind(pat, false);
						self.scope[first..].iter_mut().for_each(|binding| binding.deferred = true);
					},
				}
			},
			syn::Stmt::Macro(stmt) => self.macro_loops(&stmt.mac.tokens),
			stmt => self.visit_stmt(stmt),
		});
		self.scope.truncate(mark);
	}

	fn visit_arm(&mut self, arm: &'ast syn::Arm) {
		let mark = self.scope.len();
		self.bind(&arm.pat, false);
		visit::visit_arm(self, arm);
		self.scope.truncate(mark);
	}

	fn visit_expr_let(&mut self, expr: &'ast syn::ExprLet) {
		self.visit_expr(&expr.expr);
		self.bind(&expr.pat, false);
	}

	fn visit_macro(&mut self, mac: &'ast syn::Macro) {
		self.macro_loops(&mac.tokens);
	}

	fn visit_expr(&mut self, expr: &'ast syn::Expr) {
		if let Some(node) = Loop::of(expr) {
			return self.rewrite_loop(expr, node, Position::Value);
		}
		match expr {
			syn::Expr::Return(e) => match self.ctx.ret.clone() {
				Some(exit) => {
					let value = e.expr.as_deref().map(|value| self.expr_text(value));
					self.edits.push(Edit { range: range(expr), text: exit.apply(value.as_deref()) });
				},
				None => visit::visit_expr(self, expr),
			},
			syn::Expr::Break(e) if self.ctx.owns(e.label.as_ref()) => match self.ctx.brk.clone() {
				Some(exit) => {
					let value = e.expr.as_deref().map(|value| self.expr_text(value));
					self.edits.push(Edit { range: range(expr), text: exit.apply(value.as_deref()) });
				},
				None => visit::visit_expr(self, expr),
			},
			syn::Expr::Continue(e) if self.ctx.owns(e.label.as_ref()) => {
				if let Some(text) = self.ctx.cont.clone() {
					self.edits.push(Edit { range: range(expr), text });
				}
			},
			_ => visit::visit_expr(self, expr),
		}
	}
}
