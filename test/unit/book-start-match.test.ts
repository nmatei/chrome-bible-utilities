import { latinizeText } from "../../views/common/latinizeText";
import { getVerseInfo, formatVerseRef } from "../../views/common/bible-mappings";
import { findBookKey, findBookText, improveReference } from "../../views/common/utilities";

// content-script globals (loaded via manifest)
(global as any).latinizeText = latinizeText;
(global as any).getVerseInfo = getVerseInfo;
(global as any).formatVerseRef = formatVerseRef;

type Book = { key: string; name: string; abbreviation: string; chapters: number };

// Real books of bible.com versions (npm run update-test-books)
const books: Record<string, Book[]> = {
  en: require("./bible/version/bookCacheObj.en.json"),
  ro: require("./bible/version/bookCacheObj.ro.json"),
  uk: require("./bible/version/bookCacheObj.uk.json"),
  ru: require("./bible/version/bookCacheObj.ru.json")
};

const names = (language: string) => books[language].map(b => b.name);

describe("a book is matched by the start of its name first", () => {
  // "before" = the book matched when the text was searched anywhere in the name
  const cases = [
    { language: "en", ref: "Eph 4:4", key: "EPH", name: "Ephesians", before: "Zephaniah" },
    { language: "en", ref: "Nah 1:7", key: "NAM", name: "Nahum", before: "Jonah" },
    { language: "en", ref: "Ro 8:28", key: "ROM", name: "Romans", before: "Deuteronomy" },
    { language: "en", ref: "Re 3:20", key: "REV", name: "Revelation", before: "Jeremiah" },
    { language: "ro", ref: "Ef 4:4", key: "EPH", name: "Efeseni", before: "Ţefania" },
    { language: "ro", ref: "Ro 8:28", key: "ROM", name: "Romani", before: "Deuteronomul" },
    { language: "ro", ref: "Apo 3:20", key: "REV", name: "Apocalipsa", before: "Faptele Apostolilor" },
    { language: "uk", ref: "Ам 5:4", key: "AMO", name: "Амос", before: "1-а Самуїлова" },
    { language: "uk", ref: "Дi 2:42", key: "ACT", name: "Дiї", before: "Книга Суддiв" },
    { language: "ru", ref: "Ие 29:11", key: "JER", name: "Иеремия", before: "Бытие" },
    { language: "ru", ref: "На 1:7", key: "NAM", name: "Наум", before: "Иисус Навин" }
  ];

  test.each(cases)('$language: "$ref" -> $name (before: $before)', ({ language, ref, key, name }) => {
    const { book } = getVerseInfo(ref);
    expect({
      preview: findBookText(book, names(language)),
      opened: findBookKey(book, books[language]),
      pinned: improveReference(ref, names(language))
    }).toEqual({ preview: name, opened: key, pinned: ref });
  });
});

describe("text from the middle of the name still matches", () => {
  const cases = [
    { language: "ro", text: "cor", name: "1 Corinteni" },
    { language: "ro", text: "imp", name: "1 Împăraţilor" },
    { language: "ro", text: "cu", name: "Leviticul" },
    { language: "en", text: "sam", name: "1 Samuel" },
    { language: "ru", text: "матфея", name: "От Матфея" }
  ];

  test.each(cases)('$language: "$text" -> $name', ({ language, text, name }) => {
    expect(findBookText(text, names(language))).toBe(name);
  });
});
