import packs from "./language-bank.json" with { type: "json" };

const names = new Intl.DisplayNames(["en"], {type:"language", fallback:"none"});
const commonCodes = "af am as az be bg bs ca cs cy da el et eu fa fi fil ga gl he hr hu hy id is it ka kk km ko ky la lo lt lv mk mn ms mt my ne nl no or pl ps ro ru sa sd si sk sl so sq sr sv sw th tr uk uz vi yi zu".split(" ");
export const languageName = code => packs[code]?.name || names.of(code) || code;
export const choices = [...new Set(["en", ...Object.keys(packs), ...commonCodes])];
export function resolveLanguage(value) {
  const text = value.trim();
  const named = choices.find(code => languageName(code).toLowerCase() === text.toLowerCase());
  if (named) return named;
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(text)) throw Error("Choose a listed language or enter its language code, such as it or fr-CA.");
  try { return Intl.getCanonicalLocales(text)[0]; }
  catch { throw Error("Enter a valid language code."); }
}
export function sessionLanguages(config) {
  return config?.languages?.length ? config.languages : ["en"];
}
export function packCode(code) {
  return packs[code] ? code : code.split("-")[0];
}
export function hasBank(code) {
  return packCode(code) === "en" || Object.hasOwn(packs, packCode(code));
}
export function voiceLocale(code) {
  return code === "hi-Latn" ? "hi-IN" : code === "en" ? "en-US" : code;
}

export async function translateQuestions(questions) {
  const missing = questions.filter(q => q.needsTranslation);
  for (const language of new Set(missing.map(q => q.language))) {
    const options = {sourceLanguage:"en", targetLanguage:language};
    const service = globalThis.Translator;
    const unavailable = "This browser cannot translate generated questions into " + languageName(language) + ". Use your own questions in that language or choose a language with built-in questions.";
    if (!service || await service.availability(options) === "unavailable") throw Error(unavailable);
    let translator;
    try {
      translator = await service.create(options);
      for (const q of missing.filter(q => q.language === language)) {
        const translated = (await translator.translate(q.text)).trim();
        if (!translated) throw Error(unavailable);
        q.text = translated;
        delete q.needsTranslation;
      }
    } catch { throw Error(unavailable); }
    finally { translator?.destroy(); }
  }
}
export function localizedQuestions(config, english, count, translateMissing = false) {
  if (!count) return [];
  const langs = sessionLanguages(config);
  if (langs.every(code => packCode(code) === "en")) return english.map((q,i)=>({...q,language:langs[i % langs.length]}));
  const skills = config.skills.length ? config.skills : [config.role || "Software engineering"];
  const visits = new Map();
  const sourceIndices = new Map();
  return Array.from({length:count}, (_,i) => {
    const language = langs[i % langs.length], base = packCode(language);
    const pack = packs[base];
    if (base === "en" || (!pack && translateMissing)) {
      const next = sourceIndices.get(language) || 0;
      const source = english[next];
      if (!source) throw Error("Add another skill or reduce the question count for " + languageName(language) + ".");
      sourceIndices.set(language,next+1);
      return base === "en" ? {...source, language} : {...source, language, needsTranslation:true};
    }
    if (!pack) throw Error(languageName(language) + " needs custom questions or a configured AI interviewer for generated questions.");
    const skill = skills[i % skills.length];
    const key = JSON.stringify([language,skill]);
    const n = visits.get(key) || 0;
    visits.set(key,n+1);
    const people = ["behavioral","hr","resume-based","project-based"].includes(config.category) || (config.category === "mixed" && i % 2);
    const pattern = people ? [5,0,1,2,3,4] : [0,1,2,3,4,5];
    const ask = pack.questions[pattern[n % 6]].replace("{s}",()=>skill);
    const context = n >= 6 ? " ("+pack.contexts[(Math.floor(n/6)-1) % pack.contexts.length]+")" : "";
    return {text:ask + " " + pack.levels[["beginner","intermediate","advanced"].indexOf(config.difficulty)] + context,skill,language};
  });
}
