import { cookies } from "next/headers";
import { LANG_COOKIE, normalizeLang, type UiLang } from "./i18n";

export async function getUiLang(): Promise<UiLang> {
  const store = await cookies();
  return normalizeLang(store.get(LANG_COOKIE)?.value);
}
