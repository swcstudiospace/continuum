//! Syntactic facts about loop bodies.

use std::collections::BTreeSet;

use proc_macro2::{Span, TokenStream, TokenTree};
use syn::{
	punctuated::Punctuated,
	visit::{self, Visit},
};

/// Macros that return `Err` from the surrounding function, as `?` does.
const FAILING: [&str; 2] = ["bail", "ensure"];

/// Macros known to return `Pending` from the surrounding block.
const LEAVING: [&str; 2] = ["ready", "try_ready"];

pub(crate) struct Binding {
	pub name:     String,
	pub copy:     bool,
	/// Declared without a value.
	pub deferred: bool,
}

struct Names<F>(F);

impl<'ast, F: FnMut(&syn::Ident)> Visit<'ast> for Names<F> {
	fn visit_pat_ident(&mut self, pat: &'ast syn::PatIdent) {
		(self.0)(&pat.ident);
		visit::visit_pat_ident(self, pat);
	}
}

pub(crate) fn bind(pat: &syn::Pat, copy: bool, scope: &mut Vec<Binding>) {
	Names(|ident: &syn::Ident| scope.push(Binding { name: ident.to_string(), copy, deferred: false })).visit_pat(pat);
}

/// Binds the names of every `let` in a `while` condition.
pub(crate) fn bind_lets(cond: &syn::Expr, scope: &mut Vec<Binding>) {
	match cond {
		syn::Expr::Let(binding) => bind(&binding.pat, false, scope),
		syn::Expr::Binary(binary) => {
			bind_lets(&binary.left, scope);
			bind_lets(&binary.right, scope);
		},
		_ => {},
	}
}

/// Every name bound anywhere inside `block`.
pub(crate) fn bindings(block: &syn::Block) -> BTreeSet<String> {
	let mut names = BTreeSet::new();
	Names(|ident: &syn::Ident| {
		names.insert(ident.to_string());
	})
	.visit_block(block);
	names
}

pub(crate) fn copy_type(ty: &syn::Type) -> bool {
	match ty {
		syn::Type::Reference(reference) => reference.mutability.is_none(),
		syn::Type::Tuple(tuple) => tuple.elems.iter().all(copy_type),
		syn::Type::Array(array) => copy_type(&array.elem),
		syn::Type::Path(path) => path.path.segments.last().is_some_and(|last| {
			let name = last.ident.to_string();
			if name == "Option" {
				let syn::PathArguments::AngleBracketed(args) = &last.arguments else { return false };
				return args.args.iter().all(|arg| matches!(arg, syn::GenericArgument::Type(ty) if copy_type(ty)));
			}
			matches!(
				name.as_str(),
				"u8" | "u16" | "u32" | "u64" | "u128" | "usize" | "i8" | "i16" | "i32" | "i64" | "i128" | "isize"
					| "f32" | "f64" | "bool" | "char"
			)
		}),
		_ => false,
	}
}

/// Whether an initializer evidently has a `Copy` type.
pub(crate) fn copy_expr(expr: &syn::Expr) -> bool {
	match expr {
		syn::Expr::Lit(_) => true,
		syn::Expr::Reference(reference) => reference.mutability.is_none(),
		syn::Expr::Cast(cast) => copy_type(&cast.ty),
		syn::Expr::Unary(unary) => copy_expr(&unary.expr),
		syn::Expr::Binary(binary) => copy_expr(&binary.left) || copy_expr(&binary.right),
		syn::Expr::MethodCall(call) => {
			matches!(call.method.to_string().as_str(), "len" | "count" | "is_empty")
		},
		_ => false,
	}
}

/// Methods that usually take `self` by value. Syntax cannot tell, so a wrong
/// guess only leaves a loop to be rewritten by hand.
fn consumes(method: &str) -> bool {
	method.starts_with("into")
		|| matches!(
			method,
			"and_then"
				| "chain" | "collect"
				| "count" | "err" | "expect"
				| "filter" | "filter_map"
				| "flat_map" | "flatten"
				| "fold" | "last"
				| "map" | "map_err"
				| "ok" | "ok_or"
				| "ok_or_else" | "or_else"
				| "product" | "rev"
				| "skip" | "sum"
				| "take_while" | "unwrap"
				| "unwrap_or" | "unwrap_or_default"
				| "unwrap_or_else" | "zip"
		)
}

/// Variables that evaluating `expr` as a value moves.
pub(crate) fn moved(expr: &syn::Expr) -> BTreeSet<String> {
	fn add(expr: &syn::Expr, out: &mut BTreeSet<String>) {
		match expr {
			syn::Expr::Path(path) => out.extend(path.path.get_ident().map(ToString::to_string)),
			syn::Expr::Call(call) => {
				// A called local closure may be `FnOnce`.
				add(&call.func, out);
				call.args.iter().for_each(|arg| add(arg, out));
			},
			syn::Expr::MethodCall(call) => {
				if consumes(&call.method.to_string()) {
					add(&call.receiver, out);
				}
				call.args.iter().for_each(|arg| add(arg, out));
			},
			syn::Expr::Try(inner) => add(&inner.expr, out),
			syn::Expr::Struct(literal) => literal.fields.iter().for_each(|field| add(&field.expr, out)),
			syn::Expr::Tuple(tuple) => tuple.elems.iter().for_each(|elem| add(elem, out)),
			syn::Expr::Array(array) => array.elems.iter().for_each(|elem| add(elem, out)),
			syn::Expr::Paren(inner) => add(&inner.expr, out),
			_ => {},
		}
	}
	let mut out = BTreeSet::new();
	add(expr, &mut out);
	out
}

#[cfg(test)]
mod moved_tests {
	use super::*;

	#[test]
	fn a_consuming_receiver_and_a_callee_are_moved() {
		let names = |source: &str| {
			moved(&syn::parse_str(source).expect("parses")).into_iter().collect::<Vec<_>>()
		};
		assert_eq!(names("buf.into_iter().chain(local).collect()"), ["buf", "local"]);
		assert_eq!(names("(make.into_inner())(x)"), ["make", "x"]);
		assert_eq!(names("finish(x)"), ["finish", "x"]);
		assert!(names("buf.len()").is_empty());
	}
}

/// How control leaves one loop body. `break` and `continue` of nested loops
/// belong to those; `return`, `?` and `await` of nested loops count here.
#[derive(Default)]
pub(crate) struct Exits<'ast> {
	pub breaks:         bool,
	pub break_value:    bool,
	pub returns:        bool,
	/// A `return` sits inside a nested loop.
	pub nested_returns: bool,
	pub question:       bool,
	pub suspends:       bool,
	pub yields:         bool,
	pub jumps_out:      bool,
	pub hidden_macro:   Option<String>,
	/// Values carried by the loop's `break`s.
	pub broken:         Vec<&'ast syn::Expr>,
	/// Values carried by `return`s.
	pub returned:       Vec<&'ast syn::Expr>,
	/// Assigned variable names with the plain assignment's value.
	pub assigns:        Vec<(String, Option<&'ast syn::Expr>)>,
}

struct Scanner<'ast, 'h> {
	exits:  Exits<'ast>,
	hidden: &'h BTreeSet<String>,
	depth:  usize,
	labels: Vec<String>,
	/// The scanned loop's own label.
	own:    Option<&'h str>,
}

impl<'ast> Scanner<'ast, '_> {
	fn nested(&mut self, label: Option<&syn::Label>, is_loop: bool, visit: impl FnOnce(&mut Self)) {
		let labels = self.labels.len();
		self.labels.extend(label.map(|label| label.name.ident.to_string()));
		self.depth += usize::from(is_loop);
		visit(self);
		self.depth -= usize::from(is_loop);
		self.labels.truncate(labels);
	}

	fn jump(&mut self, label: Option<&syn::Lifetime>) -> bool {
		match label {
			Some(label) => {
				if !self.labels.iter().any(|name| label.ident == name) {
					if self.depth == 0 && self.own.is_some_and(|own| label.ident == own) {
						return true;
					}
					self.exits.jumps_out = true;
				}
				false
			},
			None => self.depth == 0,
		}
	}

	fn check_macro(&mut self, mac: &syn::Macro) {
		let Some(last) = mac.path.segments.last() else { return };
		let name = last.ident.to_string();
		let found = macro_flow(&mac.tokens);
		if LEAVING.contains(&name.as_str()) || self.hidden.contains(&name) || found.jumps {
			self.exits.hidden_macro.get_or_insert(name);
			return;
		}
		self.exits.question |= found.question || FAILING.contains(&name.as_str());
		self.exits.suspends |= found.suspends || name == "select";
	}

	fn assign(&mut self, left: &syn::Expr, value: Option<&'ast syn::Expr>) {
		if let syn::Expr::Path(path) = left
			&& let Some(name) = path.path.get_ident()
		{
			self.exits.assigns.push((name.to_string(), value));
		}
	}
}

impl<'ast> Visit<'ast> for Scanner<'ast, '_> {
	fn visit_item(&mut self, _: &'ast syn::Item) {}

	fn visit_expr_closure(&mut self, _: &'ast syn::ExprClosure) {}

	fn visit_expr_async(&mut self, _: &'ast syn::ExprAsync) {}

	fn visit_expr_for_loop(&mut self, e: &'ast syn::ExprForLoop) {
		self.visit_expr(&e.expr);
		self.nested(e.label.as_ref(), true, |this| this.visit_block(&e.body));
	}

	fn visit_expr_while(&mut self, e: &'ast syn::ExprWhile) {
		self.visit_expr(&e.cond);
		self.nested(e.label.as_ref(), true, |this| this.visit_block(&e.body));
	}

	fn visit_expr_loop(&mut self, e: &'ast syn::ExprLoop) {
		self.nested(e.label.as_ref(), true, |this| this.visit_block(&e.body));
	}

	fn visit_expr_block(&mut self, e: &'ast syn::ExprBlock) {
		self.nested(e.label.as_ref(), false, |this| this.visit_block(&e.block));
	}

	fn visit_expr_break(&mut self, e: &'ast syn::ExprBreak) {
		if self.jump(e.label.as_ref()) {
			self.exits.breaks = true;
			self.exits.break_value |= e.expr.is_some();
			self.exits.broken.extend(e.expr.as_deref());
		}
		visit::visit_expr_break(self, e);
	}

	fn visit_expr_continue(&mut self, e: &'ast syn::ExprContinue) {
		self.jump(e.label.as_ref());
	}

	fn visit_expr_return(&mut self, e: &'ast syn::ExprReturn) {
		self.exits.returns = true;
		self.exits.nested_returns |= self.depth > 0;
		self.exits.returned.extend(e.expr.as_deref());
		visit::visit_expr_return(self, e);
	}

	fn visit_expr_try(&mut self, e: &'ast syn::ExprTry) {
		self.exits.question = true;
		visit::visit_expr_try(self, e);
	}

	fn visit_expr_await(&mut self, e: &'ast syn::ExprAwait) {
		self.exits.suspends = true;
		visit::visit_expr_await(self, e);
	}

	fn visit_expr_yield(&mut self, _: &'ast syn::ExprYield) {
		self.exits.yields = true;
	}

	fn visit_expr_assign(&mut self, e: &'ast syn::ExprAssign) {
		self.assign(&e.left, Some(&e.right));
		visit::visit_expr_assign(self, e);
	}

	fn visit_macro(&mut self, mac: &'ast syn::Macro) {
		self.check_macro(mac);
	}
}

/// A syntax node whose exits can be scanned.
pub(crate) trait Scannable {
	fn walk<'ast>(&'ast self, visitor: &mut impl Visit<'ast>);
}

impl Scannable for syn::Block {
	fn walk<'ast>(&'ast self, visitor: &mut impl Visit<'ast>) {
		visitor.visit_block(self);
	}
}

impl Scannable for syn::Expr {
	fn walk<'ast>(&'ast self, visitor: &mut impl Visit<'ast>) {
		visitor.visit_expr(self);
	}
}

pub(crate) fn scan<'ast>(
	node: &'ast impl Scannable,
	hidden: &BTreeSet<String>,
	own: Option<&str>,
) -> Exits<'ast> {
	let mut scanner =
		Scanner { exits: Exits::default(), hidden, depth: 0, labels: Vec::new(), own };
	node.walk(&mut scanner);
	scanner.exits
}

pub(crate) fn has_let(expr: &syn::Expr) -> bool {
	match expr {
		syn::Expr::Let(_) => true,
		syn::Expr::Binary(binary) => has_let(&binary.left) || has_let(&binary.right),
		_ => false,
	}
}

/// Control flow written inside macro tokens.
#[derive(Default)]
pub(crate) struct MacroFlow {
	/// `break`, `continue`, `return` or `yield`, which a rewrite cannot edit.
	pub jumps:    bool,
	pub question: bool,
	pub suspends: bool,
}

pub(crate) fn macro_flow(tokens: &TokenStream) -> MacroFlow {
	fn walk(tokens: TokenStream, flow: &mut MacroFlow) {
		tokens.into_iter().fold(false, |after_value, token| match token {
			TokenTree::Ident(ident) => {
				flow.jumps |=
					["break", "continue", "return", "yield"].iter().any(|word| ident == word);
				flow.suspends |= ident == "await";
				true
			},
			// `value?`, not the `?field` sigil of tracing or `?Sized`.
			TokenTree::Punct(punct) => {
				flow.question |= after_value && punct.as_char() == '?';
				false
			},
			TokenTree::Group(group) => {
				walk(group.stream(), flow);
				true
			},
			TokenTree::Literal(_) => true,
		});
	}
	let mut flow = MacroFlow::default();
	walk(tokens.clone(), &mut flow);
	flow
}

/// Whether macro tokens contain control flow that leaves a block.
pub(crate) fn macro_exits(tokens: &TokenStream) -> bool {
	let flow = macro_flow(tokens);
	flow.jumps || flow.question || flow.suspends
}

/// Whether `text` uses the identifier `name`.
pub(crate) fn mentions(text: &str, name: &str) -> bool {
	text
		.split(|c: char| !(c.is_alphanumeric() || c == '_'))
		.any(|word| word == name)
}

/// The first loop keyword written inside macro tokens.
pub(crate) fn macro_has_loop(tokens: &TokenStream) -> Option<Span> {
	let trees: Vec<TokenTree> = tokens.clone().into_iter().collect();
	let brace = |tree: Option<&TokenTree>| {
		matches!(tree, Some(TokenTree::Group(g)) if g.delimiter() == proc_macro2::Delimiter::Brace)
	};
	trees.iter().enumerate().find_map(|(index, tree)| match tree {
		TokenTree::Group(group) => macro_has_loop(&group.stream()),
		TokenTree::Ident(ident) => {
			let rest = &trees[index + 1..];
			let looping = ident == "while"
				|| (ident == "loop" && brace(rest.first()))
				|| (ident == "for"
					&& rest
						.iter()
						.take_while(|t| !brace(Some(t)))
						.any(|t| matches!(t, TokenTree::Ident(i) if i == "in")));
			looping.then(|| ident.span())
		},
		_ => None,
	})
}

/// Whether a `cfg` predicate can only hold in a test build.
fn test_only(predicate: &syn::Meta) -> bool {
	match predicate {
		syn::Meta::Path(path) => path.is_ident("test"),
		syn::Meta::List(list) if list.path.is_ident("all") => predicates(list).iter().any(test_only),
		syn::Meta::List(list) if list.path.is_ident("any") => {
			let args = predicates(list);
			!args.is_empty() && args.iter().all(test_only)
		},
		_ => false,
	}
}

fn predicates(list: &syn::MetaList) -> Punctuated<syn::Meta, syn::Token![,]> {
	list.parse_args_with(Punctuated::parse_terminated).unwrap_or_default()
}

/// Whether the item carrying `attrs` cannot exist in a non-test build.
pub(crate) fn is_test(attrs: &[syn::Attribute]) -> bool {
	attrs.iter().any(|attr| {
		let Some(last) = attr.path().segments.last() else { return false };
		if last.ident == "test" || last.ident == "bench" {
			return true;
		}
		match &attr.meta {
			syn::Meta::List(list) if last.ident == "cfg" => predicates(list).iter().any(test_only),
			_ => false,
		}
	})
}
