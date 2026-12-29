import {
	flattenRichText,
	isRichTextAtom,
	type RichText,
	type RichTextAtom,
	type RichTextPart,
} from "@swcstudio/continuum-wire";
import type { AudioContent } from "@swcstudio/continuum-ai";
import { type AtomSymbols, formatAtomChip, shiftImageAtoms, stripAtomRefs } from "../../atoms";
import type { DraftImage } from "./attachments";
import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface ComposerClipboard {
	readonly richText: readonly RichTextPart[];
	readonly images: readonly (DraftImage | undefined)[];
}

export function joinClipboard(left: ComposerClipboard, right: ComposerClipboard, separator = ""): ComposerClipboard {
	return {
		richText: flattenRichText([left.richText, separator, shiftImageAtoms(right.richText, left.images.length)]),
		images: [...left.images, ...right.images],
	};
}
type VisionAtom = Extract<RichTextAtom, { type: "image" | "video" }>;
type AudioAtom = Extract<RichTextAtom, { type: "audio" }>;

export interface PositionedAtom {
	readonly id: number;
	readonly from: number;
	readonly to: number;
	readonly data: RichTextAtom;
	readonly label: string;
	readonly image?: DraftImage;
	readonly audio?: AudioContent;
}

export type PositionedAttachment = PositionedAtom & {
	readonly data: VisionAtom | AudioAtom | Extract<RichTextAtom, { type: "paste" }>;
};

interface MarkdownRange {
	readonly from: number;
	readonly to: number;
}

let nextAtomId = 0;

function shift<T extends MarkdownRange>(range: T, by: number): T {
	return by === 0 ? range : { ...range, from: range.from + by, to: range.to + by };
}

/** Display text and the atoms that own specific UTF-16 ranges, never identified by their labels. */
export class AtomDocument {
	constructor(
		readonly text = "",
		readonly atoms: readonly PositionedAtom[] = [],
		readonly markdown: readonly MarkdownRange[] = [],
	) {}

	static fromRichText(
		rich: RichText,
		symbols?: AtomSymbols,
		images?: readonly (DraftImage | undefined)[],
		audios?: readonly (AudioContent | undefined)[],
	): AtomDocument {
		if (typeof rich === "string") return new AtomDocument(rich);
		let text = "";
		const atoms: PositionedAtom[] = [];
		const markdown: MarkdownRange[] = [];
		each(stripAtomRefs(rich), part => {
			if (typeof part === "string") text += part;
			else if (isRichTextAtom(part)) {
				const label = formatAtomChip(part, symbols).label;
				const image = part.type === "image" || part.type === "video" ? images?.[part.n - 1] : undefined;
				const audio = part.type === "audio" ? audios?.[part.n - 1] : undefined;
				atoms.push({
					id: ++nextAtomId,
					from: text.length,
					to: text.length + label.length,
					data: part,
					label,
					...(image ? { image } : {}),
					...(audio ? { audio } : {}),
				});
				text += label;
			} else if (part.data) {
				markdown.push({ from: text.length, to: text.length + part.data.length });
				text += part.data;
			}
		});
		return new AtomDocument(text, atoms, markdown);
	}

	/** Whether a text edit would intersect a chip, including insertion inside its label. */
	overlapsAtom(from: number, to: number): boolean {
		return this.atoms.some(atom => atom.from < to && atom.to > from);
	}

	clampCursor(next: number, prev: number): number {
		next = Math.max(0, Math.min(this.text.length, next));
		{
			const walked = first(this.atoms, (atom): Returned<number> | Break | undefined => {
				if (next <= atom.from) return BREAK;
				if (next < atom.to) return returning(next < prev ? atom.from : atom.to);
			});
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
		return next;
	}

	snapRange(from: number, to: number): { from: number; to: number } {
		from = Math.max(0, Math.min(this.text.length, from));
		to = Math.max(from, Math.min(this.text.length, to));
		if (from !== to) {
			first(this.atoms, atom => {
				if (atom.from >= to) return BREAK;
				if (atom.to > from) {
					from = Math.min(from, atom.from);
					to = Math.max(to, atom.to);
				}
			});
		}
		return { from, to };
	}

	applyEdit(from: number, to: number, insert: string, cursor: number): { document: AtomDocument; cursor: number } {
		return this.#edit(from, to, insert, cursor);
	}

	insertRichText(
		from: number,
		to: number,
		rich: RichText,
		symbols?: AtomSymbols,
		images?: readonly (DraftImage | undefined)[],
		audios?: readonly (AudioContent | undefined)[],
	): { document: AtomDocument; cursor: number } {
		return this.insertDocument(from, to, AtomDocument.fromRichText(rich, symbols, images, audios));
	}

	insertDocument(from: number, to: number, insert: AtomDocument): { document: AtomDocument; cursor: number } {
		return this.#edit(from, to, insert, from + insert.text.length);
	}

	#edit(
		from: number,
		to: number,
		insert: string | AtomDocument,
		cursor: number,
	): { document: AtomDocument; cursor: number } {
		const incoming = typeof insert === "string" ? undefined : insert;
		const inserted = typeof insert === "string" ? insert : insert.text;
		const originalFrom = from;
		const originalTo = to;
		({ from, to } = this.snapRange(from, to));
		if (from === to) from = to = this.clampCursor(from, from);
		const delta = inserted.length - (to - from);
		const newCursor =
			cursor <= originalFrom
				? Math.min(cursor, from)
				: cursor <= originalFrom + inserted.length
					? cursor + from - originalFrom
					: cursor + originalTo - to + from - originalFrom;
		if (from === to && inserted === "") return { document: this, cursor: this.clampCursor(newCursor, originalFrom) };
		const text = this.text.slice(0, from) + inserted + this.text.slice(to);
		if (!this.atoms.length && !this.markdown.length && !incoming?.atoms.length && !incoming?.markdown.length) {
			const document = text === this.text ? this : new AtomDocument(text);
			return { document, cursor: document.clampCursor(newCursor, originalFrom) };
		}
		const atoms: PositionedAtom[] = [];
		each(this.atoms, atom => {
			if (atom.to <= from) atoms.push(atom);
		});
		if (incoming)
			each(incoming.atoms, atom => {
				atoms.push(shift(atom, from));
			});
		each(this.atoms, atom => {
			if (atom.from >= to) atoms.push(shift(atom, delta));
		});
		const markdown: MarkdownRange[] = [];
		first(this.markdown, range => {
			if (range.from >= from) return BREAK;
			markdown.push(range.to <= from ? range : { from: range.from, to: from });
		});
		if (incoming)
			each(incoming.markdown, range => {
				markdown.push(shift(range, from));
			});
		each(this.markdown, range => {
			if (range.to <= to) return;
			markdown.push(shift(range.from >= to ? range : { from: to, to: range.to }, delta));
		});
		const document = new AtomDocument(text, atoms, markdown);
		return { document, cursor: document.clampCursor(newCursor, originalFrom) };
	}

	toRichText(): readonly RichTextPart[] {
		return this.sliceRichText(0, this.text.length);
	}

	sliceRichText(from: number, to: number): readonly RichTextPart[] {
		({ from, to } = this.snapRange(from, to));
		if (from === to) return [];
		const parts: RichTextPart[] = [];
		let offset = from;
		let i = 0;
		let j = 0;
		{
			const spin3 = (budget: number): Break | undefined => {
				if (!(offset < to)) return BREAK;
				{
					const spin = (budget2: number): Break | undefined => {
						if (!(this.atoms[i] && this.atoms[i]!.to <= offset)) return BREAK;
						i++;
						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
				{
					const spin2 = (budget3: number): Break | undefined => {
						if (!(this.markdown[j] && this.markdown[j]!.to <= offset)) return BREAK;
						j++;
						return budget3 === 0 ? undefined : spin2(budget3 - 1);
					};
					unfold(() => spin2(64));
				}
				const atom = this.atoms[i];
				const md = this.markdown[j];
				if (atom?.from === offset) {
					parts.push(atom.data);
					offset = atom.to;
				} else if (md && md.from <= offset) {
					const end = Math.min(md.to, to);
					parts.push({ type: "md", data: this.text.slice(offset, end) });
					offset = end;
				} else {
					const end = Math.min(atom?.from ?? to, md?.from ?? to, to);
					parts.push(this.text.slice(offset, end));
					offset = end;
				}

				return budget === 0 ? undefined : spin3(budget - 1);
			};
			unfold(() => spin3(64));
		}
		return parts;
	}

	/** Relabel without changing atom identity, returning the offset correspondence for caret/selection. */
	relabel(symbols?: AtomSymbols): { document: AtomDocument; offset: (at: number) => number } {
		return this.#update(
			this.atoms.map(atom => {
				const label = formatAtomChip(atom.data, symbols).label;
				return label === atom.label ? atom : { ...atom, label };
			}),
		);
	}

	updateAtom(
		predicate: (atom: PositionedAtom) => boolean,
		update: (atom: PositionedAtom) => { data: RichTextAtom; image?: DraftImage },
		symbols?: AtomSymbols,
	): { document: AtomDocument; offset: (at: number) => number } {
		return this.#update(
			this.atoms.map(atom => {
				if (!predicate(atom)) return atom;
				const changed = update(atom);
				return { ...atom, ...changed, label: formatAtomChip(changed.data, symbols).label };
			}),
		);
	}

	#update(next: readonly PositionedAtom[]): { document: AtomDocument; offset: (at: number) => number } {
		if (next.every((atom, i) => atom === this.atoms[i])) return { document: this, offset: at => at };
		let move = 0;
		let end = 0;
		let text = "";
		const atoms = next.map((atom, i) => {
			const old = this.atoms[i]!;
			const from = old.from + move;
			text += this.text.slice(end, old.from) + atom.label;
			end = old.to;
			move += atom.label.length - old.label.length;
			const to = old.to + move;
			return atom.from === from && atom.to === to ? atom : { ...atom, from, to };
		});
		const offset = (at: number): number => {
			let delta = 0;
			{
				let cursor2 = 0;
				const spin4 = (i: number, budget4: number): Returned<number> | Break | undefined => {
					if (!(i < this.atoms.length)) return BREAK;
					const old = this.atoms[i]!;
					const atom = atoms[i]!;
					if (at <= old.from) return BREAK;
					if (at < old.to) return returning(at - old.from < old.to - at ? atom.from : atom.to);
					delta = atom.to - old.to;

					if (budget4 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin4(i + 1, budget4 - 1);
				};
				{
					const walked1 = unfold(() => spin4(cursor2, 64));
					if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
				}
			}
			return at + delta;
		};
		return {
			document: new AtomDocument(
				text + this.text.slice(end),
				atoms,
				this.markdown.map(range => ({ from: offset(range.from), to: offset(range.to) })),
			),
			offset,
		};
	}
}

export function isVisionAtom(atom: RichTextAtom): atom is VisionAtom {
	return atom.type === "image" || atom.type === "video";
}

export function isAudioAtom(atom: RichTextAtom): atom is AudioAtom {
	return atom.type === "audio";
}
