//! Streaming record input, after GoAWK's record splitters in `interp/io.go`.

use std::{
	io::{self, Read},
	rc::Rc,
};

use super::regex::AwkRegex;
use crate::openfile::OpenFile;

/// How `RS` separates records.
#[derive(Clone)]
pub(super) enum RecordSep {
	/// `RS="\n"`: lines separated by LF, with CR preserved as data.
	Newline,
	/// A single-byte `RS`.
	Byte(u8),
	/// `RS=""`: paragraphs separated by blank lines.
	Paragraph,
	/// Any longer `RS` (gawk): a regular expression.
	Regex(Rc<AwkRegex>),
}

impl RecordSep {
	/// The separator `RS` selects.
	pub fn new(rs: &[u8]) -> Result<Self, String> {
		Ok(match rs {
			b"" => Self::Paragraph,
			b"\n" => Self::Newline,
			[byte] => Self::Byte(*byte),
			_ if std::str::from_utf8(rs).is_ok_and(|s| s.chars().count() == 1) => {
				Self::Regex(Rc::new(AwkRegex::literal(rs)?))
			},
			_ => Self::Regex(Rc::new(AwkRegex::new(rs)?)),
		})
	}
}

const CHUNK: usize = 64 * 1024;

/// A buffered reader that splits its input into records without reading
/// more than it needs.
pub(super) struct RecordReader {
	src:     Box<dyn Read>,
	buf:     Vec<u8>,
	/// Start of unconsumed data in `buf`.
	start:   usize,
	/// How far past `start` the current separator search already looked.
	scanned: usize,
	eof:     bool,
	/// Seekable shared stdin to rewind over unconsumed read-ahead on drop (POSIX).
	rewind:  Option<OpenFile>,
}

impl Drop for RecordReader {
	fn drop(&mut self) {
		let excess = self.buf.len() - self.start;
		if let Some(file) = &self.rewind
			&& excess > 0
		{
			let _ = file.seek(io::SeekFrom::Current(-(excess as i64)));
		}
	}
}

impl RecordReader {
	pub fn new(src: Box<dyn Read>) -> Self {
		Self { src, buf: Vec::new(), start: 0, scanned: 0, eof: false, rewind: None }
	}

	/// A reader over shared stdin that leaves its offset after the last consumed record.
	pub fn rewinding(src: Box<dyn Read>, file: OpenFile) -> Self {
		let seekable = file.seek(io::SeekFrom::Current(0)).is_ok();
		let mut reader = Self::new(src);
		reader.rewind = seekable.then_some(file);
		reader
	}

	/// Reads more input; `false` at end of input.
	fn fill(&mut self) -> io::Result<bool> {
		if self.eof {
			return Ok(false);
		}
		if self.start > 0 {
			self.buf.drain(..self.start);
			self.start = 0;
		}
		let old = self.buf.len();
		self.buf.resize(old + CHUNK, 0);
		let read = match self.src.read(&mut self.buf[old..]) {
			Ok(n) => n,
			Err(err) => {
				self.buf.truncate(old);
				return Err(err);
			},
		};
		self.buf.truncate(old + read);
		if read == 0 {
			self.eof = true;
		}
		Ok(read > 0)
	}

	/// Takes `len` bytes from the unconsumed data into `out` and skips
	/// `skip` more.
	fn take(&mut self, out: &mut Vec<u8>, len: usize, skip: usize) {
		out.extend_from_slice(&self.buf[self.start..self.start + len]);
		self.start += len + skip;
		self.scanned = 0;
	}

	/// Reads the next record into `out` (cleared first); `false` at end of
	/// input.
	pub fn read_record(&mut self, sep: &RecordSep, out: &mut Vec<u8>) -> io::Result<bool> {
		out.clear();
		match sep {
			RecordSep::Newline | RecordSep::Byte(_) => {
				let byte = if let RecordSep::Byte(byte) = sep { *byte } else { b'\n' };
				continuum_kernel::try_unfold(|| -> io::Result<std::ops::ControlFlow<bool>> {
					let data = &self.buf[self.start..];
					if let Some(found) = memchr::memchr(byte, &data[self.scanned.min(data.len())..]) {
						let len = self.scanned + found;
						self.take(out, len, 1);
						return Ok(std::ops::ControlFlow::Break(true));
					}
					self.scanned = data.len();
					if !self.fill()? {
						return Ok(std::ops::ControlFlow::Break(self.take_rest(out, false)));
					}
					Ok(std::ops::ControlFlow::Continue(()))
				})
			},
			RecordSep::Paragraph => {
				continuum_kernel::try_unfold(|| -> io::Result<std::ops::ControlFlow<_>> {
					continuum_kernel::unfold(|| {
						if !(self.buf.get(self.start) == Some(&b'\n')) {
							return Some(());
						}
						self.start += 1;
						None
					});
					if self.start < self.buf.len() || !self.fill()? {
						return Ok(std::ops::ControlFlow::Break(()));
					}
					Ok(std::ops::ControlFlow::Continue(()))
				})?;
				self.scanned = 0;
				continuum_kernel::try_unfold(|| -> io::Result<std::ops::ControlFlow<bool>> {
					let data = &self.buf[self.start..];
					let mut found = None;
					let mut i = self.scanned.saturating_sub(1);
					continuum_kernel::unfold(|| match memchr::memchr(b'\n', &data[i..]) {
						Some(nl) => {
							let at = i + nl;
							if data.get(at + 1) == Some(&b'\n') {
								found = Some(at);
								return Some(());
							}
							i = at + 1;
							None
						},
						_ => Some(()),
					});
					if let Some(at) = found {
						self.take(out, at, 2);
						return Ok(std::ops::ControlFlow::Break(true));
					}
					self.scanned = data.len();
					if !self.fill()? {
						return Ok(std::ops::ControlFlow::Break(self.take_rest(out, true)));
					}
					Ok(std::ops::ControlFlow::Continue(()))
				})
			},
			RecordSep::Regex(regex) => continuum_kernel::try_unfold(|| -> io::Result<std::ops::ControlFlow<bool>> {
				let data = &self.buf[self.start..];
				let mut from = 0;
				let mut found = None;
				continuum_kernel::unfold(|| match regex.find_at(data, from) {
					Some((s, e)) => {
						if e > s {
							found = Some((s, e));
							return Some(());
						}
						from = s + 1;
						if from > data.len() {
							return Some(());
						}
						None
					},
					_ => Some(()),
				});
				match found {
					// A match touching the end of the buffer might grow.
					Some((s, e)) if e < data.len() || self.eof => {
						self.take(out, s, e - s);
						return Ok(std::ops::ControlFlow::Break(true));
					},
					_ => {
						if !self.fill()? && found.is_none() {
							return Ok(std::ops::ControlFlow::Break(self.take_rest(out, false)));
						}
					},
				}
				Ok(std::ops::ControlFlow::Continue(()))
			}),
		}
	}

	/// The final, unterminated record (if any) at end of input.
	fn take_rest(&mut self, out: &mut Vec<u8>, drop_newline: bool) -> bool {
		if self.start >= self.buf.len() {
			return false;
		}
		let mut len = self.buf.len() - self.start;
		if drop_newline && self.buf[self.start + len - 1] == b'\n' {
			len -= 1;
		}
		self.take(out, len, self.buf.len() - self.start - len);
		true
	}
}

#[cfg(test)]
mod tests {
	use super::*;

	fn records(input: &str, rs: &str) -> Vec<String> {
		let mut reader = RecordReader::new(Box::new(io::Cursor::new(input.as_bytes().to_vec())));
		let sep = RecordSep::new(rs.as_bytes()).unwrap();
		let mut out = Vec::new();
		let mut all = Vec::new();
		while reader.read_record(&sep, &mut out).unwrap() {
			all.push(String::from_utf8(out.clone()).unwrap());
		}
		all
	}

	#[test]
	fn splits_lines_and_bytes() {
		assert_eq!(records("a\r\nb\nc\r", "\n"), ["a\r", "b", "c\r"]);
		assert_eq!(records("a;b;", ";"), ["a", "b"]);
		assert_eq!(records("", "\n"), Vec::<String>::new());
	}

	#[test]
	fn splits_paragraphs() {
		assert_eq!(records("\n\na\nb\n\n\nc\n", ""), ["a\nb", "c"]);
	}

	#[test]
	fn splits_on_regex() {
		assert_eq!(records("a12b345c", "[0-9]+"), ["a", "b", "c"]);
	}
}
