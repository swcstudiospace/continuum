//! Block-op resolution via tree-sitter (`packages/hashline/src/block.ts` +
//! `block-resolver.ts`).

use std::{
	borrow::Cow,
	collections::{HashMap, VecDeque},
	path::Path,
	sync::{LazyLock, Mutex},
};

use continuum_ast::{
	SupportLang,
	block::{BlockRangeOptions, block_range_at},
};
use xxhash_rust::xxh64::xxh64;

use super::{
	apply::is_structural_closer,
	messages::{
		AbsoluteRangeOp, BlockCoverage, BlockDiagnosticSuggestions, BlockOp,
		block_single_line_message, block_unresolved_message,
		insert_after_block_closer_lowered_warning, insert_after_block_unresolved_lowered_warning,
		paste_after_block_closer_lowered_warning, paste_after_block_unresolved_lowered_warning,
	},
	types::{
		Anchor, BlockMode, BlockOpKind, BlockResolution, BlockSpan, Cursor, Edit, ParsedRange,
		PasteTarget,
	},
};
use crate::error::EditError;

const BLOCK_SUGGESTION_SCAN_LIMIT: u32 = 64;
const RESOLUTION_CACHE_MAX: usize = 512;
type CacheKey = (u64, usize, u32, String);
type ResolutionCache = (HashMap<CacheKey, Option<BlockSpan>>, VecDeque<CacheKey>);
static RESOLUTION_CACHE: LazyLock<Mutex<ResolutionCache>> =
	LazyLock::new(|| Mutex::new((HashMap::new(), VecDeque::new())));

/// Behavior when a block anchor cannot be resolved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unresolved {
	/// Reject the patch.
	Throw,
	/// Remove the unresolved block edit from the edit stream.
	Drop,
}

/// Whether an edit stream contains a deferred block operation.
pub fn has_block_edit(edits: &[Edit]) -> bool {
	edits.iter().any(|edit| matches!(edit, Edit::Block { .. }))
}

const fn block_mode(mode: Option<BlockMode>) -> (BlockOp, BlockOpKind) {
	match mode {
		None => (BlockOp::Replace, BlockOpKind::Replace),
		Some(BlockMode::InsertAfter) => (BlockOp::InsertAfter, BlockOpKind::InsertAfter),
		Some(BlockMode::Cut) => (BlockOp::Cut, BlockOpKind::Cut),
		Some(BlockMode::PasteAfter) => (BlockOp::PasteAfter, BlockOpKind::PasteAfter),
	}
}

fn find_next_block(anchor_line: u32, lines: &[&str], path: &str, text: &str) -> Option<BlockSpan> {
	let last = (lines.len() as u32).min(anchor_line.saturating_add(BLOCK_SUGGESTION_SCAN_LIMIT));
	if let std::ops::ControlFlow::Break(value) =
		(anchor_line.saturating_add(1)..=last).try_for_each(|line| {
			if lines
				.get((line - 1) as usize)
				.is_none_or(|value| value.trim().is_empty())
			{
				return std::ops::ControlFlow::Continue(());
			}
			if let Some(span) = native_block_resolver(path, text, line)
				&& span.start == line
				&& span.end > line
			{
				return std::ops::ControlFlow::Break(Some(span));
			}
			std::ops::ControlFlow::Continue(())
		}) {
		return value;
	}
	None
}

fn find_enclosing_block(
	anchor_line: u32,
	lines: &[&str],
	path: &str,
	text: &str,
) -> Option<BlockSpan> {
	let first = anchor_line
		.saturating_sub(BLOCK_SUGGESTION_SCAN_LIMIT)
		.max(1);
	if let std::ops::ControlFlow::Break(value) = (first..anchor_line).rev().try_for_each(|line| {
		if lines
			.get((line - 1) as usize)
			.is_none_or(|value| value.trim().is_empty())
		{
			return std::ops::ControlFlow::Continue(());
		}
		if let Some(span) = native_block_resolver(path, text, line)
			&& span.start == line
			&& span.end >= anchor_line
			&& span.end > line
		{
			return std::ops::ControlFlow::Break(Some(span));
		}
		std::ops::ControlFlow::Continue(())
	}) {
		return value;
	}
	None
}

/// Resolve deferred block operations to ordinary edits.
pub fn resolve_block_edits<'e>(
	edits: &'e [Edit],
	text: &str,
	path: &str,
	on_unresolved: Unresolved,
	on_resolved: &mut dyn FnMut(BlockResolution),
	on_warning: &mut dyn FnMut(String),
) -> Result<Cow<'e, [Edit]>, EditError> {
	if !has_block_edit(edits) {
		return Ok(Cow::Borrowed(edits));
	}
	let lines: Vec<&str> = text.split('\n').collect();
	let mut resolved = Vec::new();
	let mut synth_index = 0;
	if let std::ops::ControlFlow::Break(value) =
		IntoIterator::into_iter(edits).try_for_each(|edit| {
			let Edit::Block { anchor, payloads, mode, register, line_num, .. } = edit else {
				resolved.push(edit.clone());
				return std::ops::ControlFlow::Continue(());
			};
			let (message_op, result_op) = block_mode(*mode);
			let Some(span) = native_block_resolver(path, text, anchor.line) else {
				if matches!(mode, Some(BlockMode::InsertAfter | BlockMode::PasteAfter)) {
					let is_closer = lines
						.get((anchor.line.saturating_sub(1)) as usize)
						.is_some_and(|line| is_structural_closer(line));
					if *mode == Some(BlockMode::PasteAfter) {
						on_warning(if is_closer {
							paste_after_block_closer_lowered_warning(anchor.line)
						} else {
							paste_after_block_unresolved_lowered_warning(anchor.line)
						});
						resolved.push(Edit::Paste {
							at:          PasteTarget::Gap { cursor: Cursor::AfterAnchor(*anchor) },
							register:    register.clone(),
							line_num:    *line_num,
							index:       synth_index,
							block_start: None,
						});
						synth_index += 1;
					} else {
						on_warning(if is_closer {
							insert_after_block_closer_lowered_warning(anchor.line)
						} else {
							insert_after_block_unresolved_lowered_warning(anchor.line)
						});
						IntoIterator::into_iter(payloads).for_each(|payload| {
							resolved.push(Edit::Insert {
								cursor:      Cursor::AfterAnchor(*anchor),
								text:        payload.clone(),
								line_num:    *line_num,
								index:       synth_index,
								replacement: false,
								block_start: None,
							});
							synth_index += 1;
						});
					}
					return std::ops::ControlFlow::Continue(());
				}
				if on_unresolved == Unresolved::Drop {
					return std::ops::ControlFlow::Continue(());
				}
				let next = lines
					.get((anchor.line.saturating_sub(1)) as usize)
					.is_some_and(|line| line.trim().is_empty())
					.then(|| find_next_block(anchor.line, &lines, path, text))
					.flatten();
				let enclosing = next
					.is_none()
					.then(|| find_enclosing_block(anchor.line, &lines, path, text))
					.flatten();
				let suggestions =
					BlockDiagnosticSuggestions { next_block: next, enclosing_block: enclosing };
				let range_op = if message_op == BlockOp::Cut {
					AbsoluteRangeOp::Cut
				} else {
					AbsoluteRangeOp::Replace
				};
				return std::ops::ControlFlow::Break(Err(EditError::apply(format!(
					"line {line_num}: {}",
					block_unresolved_message(
						anchor.line,
						range_op,
						Some(&lines),
						&suggestions,
						register.as_deref(),
						block_coverage(path),
					)
				))));
			};
			if span.start == span.end {
				if on_unresolved == Unresolved::Drop {
					return std::ops::ControlFlow::Continue(());
				}
				let enclosing = find_enclosing_block(anchor.line, &lines, path, text);
				return std::ops::ControlFlow::Break(Err(EditError::apply(format!(
					"line {line_num}: {}",
					block_single_line_message(anchor.line, message_op, enclosing)
				))));
			}
			on_resolved(BlockResolution {
				anchor_line: anchor.line,
				start:       span.start,
				end:         span.end,
				op:          result_op,
			});
			match mode {
				Some(BlockMode::PasteAfter) => {
					resolved.push(Edit::Paste {
						at:          PasteTarget::Gap {
							cursor: Cursor::AfterAnchor(Anchor { line: span.end }),
						},
						register:    register.clone(),
						line_num:    *line_num,
						index:       synth_index,
						block_start: Some(span.start),
					});
					synth_index += 1;
				},
				Some(BlockMode::Cut) => {
					resolved.push(Edit::Cut {
						range:    ParsedRange {
							start: Anchor { line: span.start },
							end:   Anchor { line: span.end },
						},
						register: register.clone(),
						line_num: *line_num,
						index:    synth_index,
					});
					synth_index += 1;
					(span.start..=span.end).for_each(|line| {
						resolved.push(Edit::Delete {
							anchor:        Anchor { line },
							line_num:      *line_num,
							index:         synth_index,
							old_assertion: None,
						});
						synth_index += 1;
					});
				},
				Some(BlockMode::InsertAfter) => {
					IntoIterator::into_iter(payloads).for_each(|payload| {
						resolved.push(Edit::Insert {
							cursor:      Cursor::AfterAnchor(Anchor { line: span.end }),
							text:        payload.clone(),
							line_num:    *line_num,
							index:       synth_index,
							replacement: false,
							block_start: Some(span.start),
						});
						synth_index += 1;
					});
				},
				None if register.is_some() => {
					resolved.push(Edit::Paste {
						at:          PasteTarget::Span {
							range: ParsedRange {
								start: Anchor { line: span.start },
								end:   Anchor { line: span.end },
							},
						},
						register:    register.clone(),
						line_num:    *line_num,
						index:       synth_index,
						block_start: None,
					});
					synth_index += 1;
				},
				None => {
					IntoIterator::into_iter(payloads).for_each(|payload| {
						resolved.push(Edit::Insert {
							cursor:      Cursor::BeforeAnchor(Anchor { line: span.start }),
							text:        payload.clone(),
							line_num:    *line_num,
							index:       synth_index,
							replacement: true,
							block_start: None,
						});
						synth_index += 1;
					});
					(span.start..=span.end).for_each(|line| {
						resolved.push(Edit::Delete {
							anchor:        Anchor { line },
							line_num:      *line_num,
							index:         synth_index,
							old_assertion: None,
						});
						synth_index += 1;
					});
				},
			}
			std::ops::ControlFlow::Continue(())
		}) {
		return value;
	}
	Ok(Cow::Owned(resolved))
}

/// How far block locators reach in `path`'s language.
fn block_coverage(path: &str) -> BlockCoverage {
	match SupportLang::from_path(Path::new(path)) {
		None => BlockCoverage::NoGrammar,
		Some(SupportLang::Vue | SupportLang::Svelte | SupportLang::Astro) => {
			BlockCoverage::NoEmbedded
		},
		Some(_) => BlockCoverage::Full,
	}
}

/// Resolve the enclosing syntax block at a 1-indexed line, memoized by content
/// and path.
pub fn native_block_resolver(path: &str, text: &str, line: u32) -> Option<BlockSpan> {
	let key = (xxh64(text.as_bytes(), 0), text.len(), line, path.to_owned());
	if let Ok(guard) = RESOLUTION_CACHE.lock()
		&& let Some(cached) = guard.0.get(&key)
	{
		return *cached;
	}
	let result = block_range_at(BlockRangeOptions {
		code: text.to_owned(),
		lang: None,
		path: Some(path.to_owned()),
		line,
	})
	.ok()
	.flatten()
	.map(|range| BlockSpan { start: range.start_line, end: range.end_line });
	if let Ok(mut guard) = RESOLUTION_CACHE.lock() {
		if guard.0.len() >= RESOLUTION_CACHE_MAX
			&& let Some(oldest) = guard.1.pop_front()
		{
			guard.0.remove(&oldest);
		}
		guard.1.push_back(key.clone());
		guard.0.insert(key, result);
	}
	result
}
