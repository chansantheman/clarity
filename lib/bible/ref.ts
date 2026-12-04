import { bookById, type TranslationCode } from './canon';
import { isKnownTranslationCode } from './catalog';

export type ChapterRef = `${TranslationCode}.${number}.${number}`;

export type BibleRef = { code: TranslationCode; book: number; chapter: number };

export function parseRef(ref: string | undefined): BibleRef | null {
  if (!ref) return null;
  // Codes are 2-10 uppercase letters/digits (see canon.ts's
  // TRANSLATION_CODE_PATTERN) — several PrayerPulse codes are alphanumeric
  // (TS2009, CSB17, NIV2011), so this can't be letters-only.
  const match = /^([A-Z0-9]{2,10})\.(\d+)\.(\d+)$/.exec(ref);
  if (!match) return null;

  const [, translationStr, bookStr, chapterStr] = match;
  if (!isKnownTranslationCode(translationStr)) return null;

  const bookId = Number(bookStr);
  const chapter = Number(chapterStr);
  if (!Number.isSafeInteger(bookId) || !Number.isSafeInteger(chapter)) return null;

  const book = bookById(bookId);
  if (!book || chapter < 1 || chapter > book.chapters) return null;

  return {
    code: translationStr as TranslationCode,
    book: bookId,
    chapter,
  };
}

export function formatRef(ref: BibleRef): string {
  return `${ref.code}.${ref.book}.${ref.chapter}`;
}

export function chapterPassageId(ref: BibleRef): string {
  return `bible:${ref.code}:${ref.book}:${ref.chapter}`;
}

export function parseChapterPassageId(id: string): BibleRef | null {
  if (!id.startsWith('bible:')) return null;
  const parts = id.substring(6).split(':');
  if (parts.length !== 3) return null;
  return parseRef(parts.join('.'));
}

export function formatVerseRef(ref: BibleRef, verse: number): string {
  const book = bookById(ref.book);
  return `${book ? book.name : ''} ${ref.chapter}:${verse}`;
}

export function formatChapterRef(ref: BibleRef): string {
  const book = bookById(ref.book);
  return `${book ? book.name : ''} ${ref.chapter}`;
}
