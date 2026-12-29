//! Original script rows, split only at source, syntax and style boundaries.
use super::{
	analysis::Analysis,
	model::{Layers, NodeKey, Options, Row, Segment},
	printer::source_map,
	runtime::{Runtime, VizSource},
};

struct Located {
	key:   NodeKey,
	range: [u32; 2],
	style: Option<String>,
}
#[derive(Debug)]
pub struct Static {
	rows: Vec<Row>,
}
pub fn render(
	source: &impl VizSource,
	runtime: &Runtime<'_>,
	options: &Options,
	analysis: &Analysis,
) -> Vec<Row> {
	let prepared = super::printer::raw_static(source, analysis, options.layers.color);
	project(&prepared, runtime, options, analysis)
}
pub(super) fn prepare(source: &impl VizSource, analysis: &Analysis, color: bool) -> Static {
	let mut owners = Vec::new();
	let mut colors = Vec::new();
	(0..source.unit_count()).for_each(|index| {
		let Some(unit) = source.unit(index) else {
			return;
		};
		let map = source_map(source, &unit);
		IntoIterator::into_iter(&analysis.spans).for_each(|(key, span)| {
			if key.unit != unit.index || key.source != 0 {
				return;
			}
			if let Some(range) = map.range(*span) {
				let Some(owner) = analysis.owners.get(key).copied() else {
					return;
				};
				if owner == *key {
					owners.push(Located { key: *key, range, style: None });
				}
			}
		});
		IntoIterator::into_iter(&analysis.heredocs).for_each(|(key, span)| {
			if key.unit == unit.index
				&& key.source == 0
				&& let Some(range) = map.range(*span)
			{
				owners.push(Located { key: *key, range, style: None });
			}
		});
		IntoIterator::into_iter(&analysis.colors).for_each(|(key, span, style)| {
			if key.unit != unit.index || key.source != 0 || style == "kw" {
				return;
			}
			if let Some(range) = map.range(*span) {
				colors.push(Located { key: *key, range, style: Some(style.clone()) });
			}
		});
	});
	owners.sort_unstable_by_key(|owner| (owner.range, owner.key));
	let bytes: &[u8] = source.script().as_ref();
	let script = String::from_utf8_lossy(bytes);
	trivia(&script, &owners, &mut colors);
	let layers = Layers { color, ..Layers::default() };
	let mut prepared = rows(&script, layers, &owners, &colors);
	IntoIterator::into_iter(&mut prepared).for_each(|row| {
		let [lo, hi] = row.range.unwrap_or_default();
		IntoIterator::into_iter(&owners).for_each(|owner| {
			if lo <= owner.range[0]
				&& owner.range[0] <= hi
				&& let Some(effects) = analysis.effects.get(&owner.key)
			{
				row.effects.extend(effects.iter().cloned());
			}
		});
	});
	Static { rows: prepared }
}
pub(super) fn project(
	prepared: &Static,
	runtime: &Runtime<'_>,
	options: &Options,
	analysis: &Analysis,
) -> Vec<Row> {
	let mut rows = prepared.rows.clone();
	IntoIterator::into_iter(&mut rows).for_each(|row| {
		let mut metadata = None;
		IntoIterator::into_iter(&mut row.segments).for_each(|segment| {
			let Some(safe_false) = decorate(segment, runtime, analysis) else {
				return;
			};
			let key = segment.node.expect("decorated canonical leaf");
			if let Some(observation) = runtime.observation(key) {
				let state = segment.state.expect("decorated runtime state");
				if observation.execution_seq > row.execution_seq {
					row.execution_seq = observation.execution_seq;
					row.executed_at_ns = observation.executed_at_ns;
					row.state = Some(state);
				}
				if let Some(value) = super::printer::metadata(observation, safe_false, true) {
					metadata = Some(value);
				}
			}
		});
		row.active = Some(
			row.segments
				.iter()
				.any(|segment| segment.active == Some(true)),
		);
		row.meta = metadata;
		if !options.layers.effects {
			row.effects.clear();
		}
	});
	rows
}
/// Original quoted source with actual canonical leaf observations, without
/// projecting or scanning the rest of the script for each word.
pub fn literal(
	source: &impl VizSource,
	runtime: &Runtime<'_>,
	options: &Options,
	analysis: &Analysis,
	range: [u32; 2],
) -> Option<Vec<Segment>> {
	let prepared = super::printer::raw_static(source, analysis, options.layers.color);
	let mut segments = slice(&prepared, range)?;
	IntoIterator::into_iter(&mut segments).for_each(|segment| {
		decorate(segment, runtime, analysis);
	});
	Some(segments)
}
fn decorate(segment: &mut Segment, runtime: &Runtime<'_>, analysis: &Analysis) -> Option<bool> {
	let key = segment.node?;
	let leaf = analysis.leaves.contains(&key);
	segment.active = Some(leaf && runtime.active(key));
	if !leaf {
		return None;
	}
	let observation = runtime.observation(key)?;
	let safe_false = analysis.guards.contains(&key)
		&& observation.status == Some(1)
		&& matches!(observation.resolved, None | Some(crate::bash::event::ResolvedKind::Intrinsic));
	segment.state = Some(if safe_false {
		crate::bash::trace::State::Ok
	} else {
		observation.state
	});
	segment.execution_node = Some(key);
	segment.executed_at_ns = observation.executed_at_ns;
	segment.execution_seq = observation.execution_seq;
	if let Some(status) = observation
		.status
		.filter(|status| *status != 0 && !safe_false)
	{
		segment.tip = Some(format!("exit {status}"));
	}
	Some(safe_false)
}
fn byte_at(text: &str, target: u32) -> Option<usize> {
	let mut units = 0;
	if let std::ops::ControlFlow::Break(value) = text.char_indices().try_for_each(|(byte, ch)| {
		if units == target {
			return std::ops::ControlFlow::Break(Some(byte));
		}
		units += ch.len_utf16() as u32;
		if units > target {
			return std::ops::ControlFlow::Break(None);
		}
		std::ops::ControlFlow::Continue(())
	}) {
		return value;
	}
	(units == target).then_some(text.len())
}
fn slice(prepared: &Static, [lo, hi]: [u32; 2]) -> Option<Vec<Segment>> {
	let end = prepared.rows.last()?.range?[1];
	if lo > hi || hi > end {
		return None;
	}
	let first = prepared
		.rows
		.partition_point(|row| row.range.is_some_and(|range| range[1] < lo));
	let mut cursor = lo;
	let mut result = Vec::new();
	// `Break(None)` passed the range; `Break(Some(_))` is the finished slice.
	let rows = prepared.rows.iter().enumerate().skip(first);
	let ended =
		continuum_kernel::try_each(rows, |(index, row)| -> Option<std::ops::ControlFlow<_>> {
			let [row_lo, row_hi] = row.range?;
			if row_lo > hi {
				return Some(std::ops::ControlFlow::Break(None));
			}
			let segments = continuum_kernel::try_each(
				&row.segments,
				|segment| -> Option<std::ops::ControlFlow<_>> {
					let [segment_lo, segment_hi] = segment.range?;
					if lo == hi && segment_lo <= lo && lo <= segment_hi {
						byte_at(&segment.text, lo - segment_lo)?;
						return Some(std::ops::ControlFlow::Break(std::mem::take(&mut result)));
					}
					let start = lo.max(segment_lo);
					let stop = hi.min(segment_hi);
					if start >= stop {
						return Some(std::ops::ControlFlow::Continue(()));
					}
					if start != cursor {
						return None;
					}
					let a = byte_at(&segment.text, start - segment_lo)?;
					let b = byte_at(&segment.text, stop - segment_lo)?;
					result.push(Segment {
						text: segment.text[a..b].to_owned(),
						style: segment.style.clone(),
						node: segment.node,
						range: Some([start, stop]),
						..Segment::default()
					});
					cursor = stop;
					Some(std::ops::ControlFlow::Continue(()))
				},
			)?;
			if let std::ops::ControlFlow::Break(done) = segments {
				return Some(std::ops::ControlFlow::Break(Some(done)));
			}
			if lo <= row_hi && row_hi < hi && index + 1 < prepared.rows.len() {
				if cursor != row_hi {
					return None;
				}
				result.push(Segment {
					text: "\n".into(),
					range: Some([row_hi, row_hi + 1]),
					..Segment::default()
				});
				cursor = row_hi + 1;
			}
			if cursor == hi {
				return Some(std::ops::ControlFlow::Break(Some(std::mem::take(&mut result))));
			}
			Some(std::ops::ControlFlow::Continue(()))
		})?;
	match ended {
		std::ops::ControlFlow::Break(Some(done)) => Some(done),
		_ => (cursor == hi).then_some(result),
	}
}
// Trivia has no AST node identity. Protect canonical words before examining the
// gaps; any presentation owner remains an actual containing command.
fn trivia(script: &str, owners: &[Located], colors: &mut Vec<Located>) {
	let Some(fallback) = owners.first().map(|owner| owner.key) else {
		return;
	};
	let protected: Vec<[u32; 2]> = colors.iter().map(|color| color.range).collect();
	let mut offset = 0u32;
	script.split('\n').for_each(|line| {
		let mut iter = line
			.char_indices()
			.scan(offset, |at, (byte, ch)| {
				let start = *at;
				*at += ch.len_utf16() as u32;
				Some((byte, ch, start))
			})
			.peekable();
		continuum_kernel::unfold(|| match iter.next() {
			Some((byte, ch, start)) => {
				if protected
					.iter()
					.any(|range| range[0] <= start && start < range[1])
				{
					return None;
				}
				let mut end = start + ch.len_utf16() as u32;
				let style = if ch == '#' {
					// A hash starts a comment only at a token boundary.
					if byte != 0
						&& !line[..byte].ends_with(|c: char| c.is_whitespace() || ";|&()".contains(c))
					{
						return None;
					}
					end = offset + line.encode_utf16().count() as u32;
					continuum_kernel::unfold(|| {
						if iter.next().is_none() {
							return Some(());
						}
						None
					});
					"comment"
				} else if "|;&".contains(ch) {
					if let Some(&(next_byte, next, _)) = iter.peek()
						&& next == ch
						&& next_byte == byte + ch.len_utf8()
					{
						iter.next();
						end += 1;
					}
					"op"
				} else if ch.is_ascii_alphabetic() {
					let mut byte_end = byte + 1;
					continuum_kernel::unfold(|| match iter.peek() {
						Some(&(next_byte, next, _)) => {
							if next.is_ascii_alphanumeric() || next == '_' {
								iter.next();
								byte_end = next_byte + next.len_utf8();
								end += next.len_utf16() as u32;
							} else {
								return Some(());
							}
							None
						},
						_ => Some(()),
					});
					if !matches!(
						&line[byte..byte_end],
						"for"
							| "in"
							| "do"
							| "done"
							| "if"
							| "then"
							| "else"
							| "elif"
							| "fi"
							| "case"
							| "esac"
							| "while"
							| "until"
							| "function"
							| "select"
					) {
						return None;
					}
					"kw"
				} else {
					return None;
				};
				let key = owners
					.iter()
					.filter(|owner| owner.range[0] <= start && owner.range[1] >= end)
					.min_by_key(|owner| owner.range[1] - owner.range[0])
					.map_or(fallback, |owner| owner.key);
				colors.push(Located { key, range: [start, end], style: Some(style.into()) });
				None
			},
			_ => Some(()),
		});
		offset += line.encode_utf16().count() as u32 + 1;
	});
}
fn rows(script: &str, layers: Layers, owners: &[Located], colors: &[Located]) -> Vec<Row> {
	let mut offset = 0u32;
	script
		.split('\n')
		.enumerate()
		.map(|(line, text)| {
			let lo = offset;
			let hi = lo + text.encode_utf16().count() as u32;
			offset = hi + 1;
			let mut marks = vec![lo, hi];
			owners.iter().chain(colors).for_each(|span| {
				IntoIterator::into_iter(span.range).for_each(|boundary| {
					if boundary > lo && boundary < hi {
						marks.push(boundary);
					}
				});
			});
			marks.sort_unstable();
			marks.dedup();
			let boundaries: Vec<(u32, usize)> = text
				.char_indices()
				.scan(lo, |at, (byte, ch)| {
					let pair = (*at, byte);
					*at += ch.len_utf16() as u32;
					Some(pair)
				})
				.chain(std::iter::once((hi, text.len())))
				.collect();
			let mut segments = Vec::new();
			marks.windows(2).for_each(|pair| {
				let start = pair[0];
				let end = pair[1];
				let Some(a) = boundaries
					.iter()
					.find(|(at, _)| *at == start)
					.map(|(_, byte)| *byte)
				else {
					return;
				};
				let Some(b) = boundaries
					.iter()
					.find(|(at, _)| *at == end)
					.map(|(_, byte)| *byte)
				else {
					return;
				};
				let owner = owners
					.iter()
					.filter(|o| o.range[0] <= start && o.range[1] >= end)
					.min_by_key(|o| (o.range[1] - o.range[0], o.key));
				let style = colors
					.iter()
					.filter(|s| s.range[0] <= start && s.range[1] >= end)
					.min_by_key(|s| s.range[1] - s.range[0])
					.and_then(|s| s.style.as_deref());
				let style = style.and_then(|style| {
					let filtered = style
						.split_whitespace()
						.filter(|token| {
							layers.color || matches!(*token, "uncompiled" | "failure" | "structural")
						})
						.collect::<Vec<_>>()
						.join(" ");
					(!filtered.is_empty()).then_some(filtered)
				});
				segments.push(Segment {
					text: text[a..b].to_owned(),
					node: owner.map(|o| o.key),
					range: Some([start, end]),
					style,
					..Segment::default()
				});
			});
			Row {
				id: format!("raw-{line}"),
				range: Some([lo, hi]),
				role: Some("raw"),
				segments,
				..Row::default()
			}
		})
		.collect()
}
#[cfg(test)]
mod tests {
	use super::*;
	#[test]
	fn exact_original_all_layers() {
		let script = "# comment 😀\n\techo 'a b'  # retained\n\necho \\\n  tail\n";
		for mask in 0..32 {
			let layers = Layers {
				color:   mask & 1 != 0,
				inline:  mask & 2 != 0,
				idioms:  mask & 4 != 0,
				effects: mask & 8 != 0,
				unwrap:  mask & 16 != 0,
			};
			let rows = rows(script, layers, &[], &[]);
			assert_eq!(
				rows
					.iter()
					.map(|row| row
						.segments
						.iter()
						.map(|s| s.text.as_str())
						.collect::<String>())
					.collect::<Vec<_>>()
					.join("\n"),
				script
			);
			assert!(
				rows
					.iter()
					.flat_map(|r| &r.segments)
					.all(|s| !s.text.contains('\n'))
			);
		}
	}
	#[test]
	fn literal_slices_exact_unicode_and_newlines() {
		let prepared = Static { rows: rows("a😀\n\n'b'\n", Layers::default(), &[], &[]) };
		let selected = slice(&prepared, [1, 8]).unwrap();
		assert_eq!(
			selected
				.iter()
				.map(|segment| segment.text.as_str())
				.collect::<String>(),
			"😀\n\n'b'"
		);
		assert_eq!(selected.first().unwrap().range, Some([1, 3]));
		assert!(slice(&prepared, [2, 3]).is_none());
		assert!(slice(&prepared, [2, 2]).is_none());
		assert!(slice(&prepared, [0, 20]).is_none());
		assert_eq!(
			slice(&prepared, [3, 5])
				.unwrap()
				.iter()
				.map(|s| s.text.as_str())
				.collect::<String>(),
			"\n\n"
		);
		assert_eq!(slice(&prepared, [8, 9]).unwrap()[0].text, "\n");
	}
	#[test]
	fn trivia_never_recolors_quoted_hashes() {
		use crate::bash::syntax::NodeId;
		let key = NodeKey::engine(0, NodeId(1));
		let owners = [Located { key, range: [0, 20], style: None }];
		let mut colors = vec![Located { key, range: [5, 8], style: Some("str".into()) }];
		trivia("echo '#' # tail", &owners, &mut colors);
		assert_eq!(
			colors
				.iter()
				.filter(|c| c.style.as_deref() == Some("comment"))
				.map(|c| c.range)
				.collect::<Vec<_>>(),
			vec![[9, 15]]
		);
		let result = rows("echo '#' # tail", Layers::default(), &owners, &colors);
		assert_eq!(
			result[0]
				.segments
				.iter()
				.map(|s| s.text.as_str())
				.collect::<String>(),
			"echo '#' # tail"
		);
	}
	#[test]
	fn smallest_canonical_owner_and_structural_style() {
		use crate::bash::syntax::NodeId;
		let outer = NodeKey::engine(2, NodeId(9));
		let inner = NodeKey::engine(2, NodeId(4));
		let owners = [Located { key: outer, range: [0, 6], style: None }, Located {
			key:   inner,
			range: [2, 4],
			style: None,
		}];
		let colors = [Located { key: inner, range: [2, 4], style: Some("str structural".into()) }];
		let layers = Layers { color: false, ..Layers::default() };
		let result = rows("a 😀 b", layers, &owners, &colors);
		assert_eq!(result[0].segments[1].node, Some(inner));
		assert_eq!(result[0].segments[1].style.as_deref(), Some("structural"));
	}
}
