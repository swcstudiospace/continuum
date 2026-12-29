//! uucore-compatible canonicalization over any backend, URL-aware.
//!
//! Mirrors `uucore::fs::canonicalize`: the same missing-component and
//! symlink-resolution modes, trailing-slash directory checks, and loop
//! detection, but `scheme://` is a root that `..` never climbs above, and
//! every lookup goes through a [`Resolver`] instead of the host.

use std::{
	collections::{HashSet, VecDeque},
	future::Future,
	io,
	path::{MAIN_SEPARATOR, Path, PathBuf},
};

use crate::{
	error::symlink_loop,
	options::{CanonicalizeOptions, MissingHandling, ResolveMode},
	path::{Part, PathBuilder, normalize_lexically, parent_path, parts},
};

/// Symlinks followed before loop detection starts (uucore's threshold).
const SYMLINKS_BEFORE_LOOP_CHECK: u32 = 20;

/// Filesystem lookups needed by [`canonicalize`].
pub(crate) trait Resolver: Sync {
	/// `Some(target)` when `path` itself is a symbolic link.
	fn symlink_target(
		&self,
		path: &Path,
	) -> impl Future<Output = io::Result<Option<PathBuf>>> + Send;

	/// `path` exists (following symlinks).
	fn exists(&self, path: &Path) -> impl Future<Output = bool> + Send;

	/// `path` is an existing directory; `ENOTDIR`/`ENOENT`/... otherwise.
	fn require_dir(&self, path: &Path) -> impl Future<Output = io::Result<()>> + Send;
}

fn ends_with_separator(path: &Path) -> bool {
	let bytes = path.as_os_str().as_encoded_bytes();
	bytes.ends_with(b"/")
		|| bytes.ends_with(
			MAIN_SEPARATOR
				.encode_utf8(&mut [0; char::MAX_LEN_UTF8])
				.as_bytes(),
		)
}

fn remaining_path(parts: &VecDeque<Part>) -> PathBuf {
	let mut out = PathBuf::new();
	IntoIterator::into_iter(parts).for_each(|part| match part {
		Part::Root(root) => out.push(root),
		Part::Cur => out.push("."),
		Part::Parent => out.push(".."),
		Part::Normal(name) => out.push(name),
	});
	out
}

/// Canonicalizes an absolute (host or URL) path.
///
/// Relative host paths are made absolute by the resolver's caller; a
/// relative path reaching here is resolved relative to nothing (left
/// relative), which only providers can give meaning to.
pub(crate) async fn canonicalize<R: Resolver>(
	resolver: &R,
	original: &Path,
	options: &CanonicalizeOptions,
) -> io::Result<PathBuf> {
	let has_to_be_directory =
		matches!(options.missing, MissingHandling::Normal | MissingHandling::Existing)
			&& ends_with_separator(original);
	let logical;
	let path = if options.resolve == ResolveMode::Logical {
		logical = normalize_lexically(original);
		logical.as_path()
	} else {
		original
	};

	let state = (
		VecDeque::<Part>::from(parts(path)),
		PathBuilder::default(),
		0u32,
		HashSet::<(PathBuf, PathBuf)>::new(),
	);
	let result = continuum_kernel::drive(
		state,
		|(mut pending, mut result, mut followed, mut visited)| async move {
			let Some(part) = pending.pop_front() else {
				return std::ops::ControlFlow::Break(Ok::<_, io::Error>(result));
			};
			match part {
				Part::Root(root) => {
					result.set_root(root);
					return std::ops::ControlFlow::Continue((pending, result, followed, visited));
				},
				Part::Cur => {
					return std::ops::ControlFlow::Continue((pending, result, followed, visited));
				},
				Part::Parent => {
					result.pop();
					return std::ops::ControlFlow::Continue((pending, result, followed, visited));
				},
				Part::Normal(name) => result.push(name),
			}
			if options.resolve == ResolveMode::None {
				return std::ops::ControlFlow::Continue((pending, result, followed, visited));
			}
			let current = result.to_path();
			match resolver.symlink_target(&current).await {
				Ok(Some(target)) => {
					parts(&target).into_iter().rev().for_each(|part| {
						pending.push_front(part);
					});
					if followed < SYMLINKS_BEFORE_LOOP_CHECK {
						followed += 1;
					} else {
						let dir = parent_path(&current).map_or_default(Path::to_path_buf);
						if !visited.insert((dir, remaining_path(&pending))) {
							return std::ops::ControlFlow::Break(Err(symlink_loop()));
						}
					}
					result.pop();
				},
				Ok(None) => {},
				Err(err) => {
					if options.missing == MissingHandling::Existing
						|| (options.missing == MissingHandling::Normal && !pending.is_empty())
					{
						return std::ops::ControlFlow::Break(Err(err));
					}
				},
			}
			std::ops::ControlFlow::Continue((pending, result, followed, visited))
		},
	)
	.await?;

	let result = result.to_path();
	match options.missing {
		MissingHandling::Existing => {
			if has_to_be_directory {
				resolver.require_dir(&result).await?;
			}
		},
		MissingHandling::Normal => {
			if resolver.exists(&result).await {
				if has_to_be_directory {
					resolver.require_dir(&result).await?;
				}
			} else if let Some(parent) = parent_path(&result) {
				resolver.require_dir(parent).await?;
			}
		},
		MissingHandling::Missing => {},
	}
	Ok(result)
}
