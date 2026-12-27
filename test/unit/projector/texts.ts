/**
 * Texts projected in font-size.test.ts, with the same html as the extension sends to the projector
 */

const john_3_16 =
  "Fiindcă atât de mult a iubit Dumnezeu lumea, că a dat pe singurul Lui Fiu, pentru ca oricine crede în El să nu piară, ci să aibă viața veșnică.";

const romans_8_38 = [
  "Căci sunt bine încredințat că nici moartea, nici viața, nici îngerii, nici stăpânirile, nici puterile, nici lucrurile de acum, nici cele viitoare,",
  "nici înălțimea, nici adâncimea, nicio altă făptură nu vor fi în stare să ne despartă de dragostea lui Dumnezeu care este în Isus Hristos, Domnul nostru."
];

const psalm_23 = [
  "Domnul este Păstorul meu: nu voi duce lipsă de nimic.",
  "El mă paște în pășuni verzi și mă duce la ape de odihnă;",
  "îmi înviorează sufletul și mă povățuiește pe cărări drepte, din pricina Numelui Său.",
  "Chiar dacă ar fi să umblu prin valea umbrei morții, nu mă tem de niciun rău, căci Tu ești cu mine. Toiagul și nuiaua Ta mă mângâie.",
  "Tu îmi întinzi masa în fața potrivnicilor mei, îmi ungi capul cu untdelemn și paharul meu este plin de dă peste el.",
  "Da, fericirea și îndurarea mă vor însoți în toate zilele vieții mele și voi locui în Casa Domnului până la sfârșitul zilelor mele."
];

// real verses, repeated until there are enough of them
const manyVerses = (count: number) => {
  const verses = [...psalm_23, john_3_16, ...romans_8_38];
  return Array.from({ length: count }, (_, i) => verses[i % verses.length]);
};

// see getDisplayText (views/main/index.js); hyphens are non-breaking (updateText in views/projector/tab.js)
function versesHtml(reference: string, verses: string[], firstVerse = 1) {
  const content = verses.map((text, i) => `<p class="verse "><sup>${firstVerse + i}</sup>&nbsp;${text}</p>`);
  return (`<h1 class="reference">${reference}</h1> ` + content.join("\n")).replace(/-/g, "\u2011");
}

// see projectLiveText (views/main/actions.js)
const liveTextHtml = (title: string, html: string) => `<h1>${title}</h1>${html}`;

const list = (items: string[], prefix = "") => `<ul>${items.map(item => `<li>${prefix}${item}</li>`).join("")}</ul>`;

const program = ["Rugăciune", "Cântare comună", "Citirea Bibliei", "Predica", "Anunțuri"];

export const texts: Record<string, string> = {
  "very short verse (John 11:35)": versesHtml("Ioan 11:35", ["Isus plângea."], 35),
  "medium verse (John 3:16)": versesHtml("Ioan 3:16", [john_3_16], 16),
  "medium to long (Romans 8:38-39)": versesHtml("Romani 8:38-39", romans_8_38, 38),
  "4 verses (Psalm 23:1-4)": versesHtml("Psalmul 23:1-4", psalm_23.slice(0, 4)),
  "15 verses": versesHtml("Psalmul 23:1-15", manyVerses(15)),
  "300 verses": versesHtml("Psalmul 23:1-300", manyVerses(300)),
  "Live Text: title and one line": liveTextHtml("Bun venit!", "<p>Ne bucurăm că ești aici</p>"),
  "Live Text: list": liveTextHtml("Programul de azi", list(program)),
  "Live Text: checklist": liveTextHtml("De pregătit", list(program, '<input type="checkbox"> ')),
  "Live Text: long": liveTextHtml(
    "Anunțuri",
    `<p>${john_3_16}</p><p>${psalm_23[3]}</p>${list([...program, ...psalm_23])}<p>${psalm_23[4]}</p>`
  )
};
