import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import detector from "i18next-browser-languagedetector";
import translationZhCN from '@/../public/locales/zh-CN/translation.json';
import translationDeDE from '@/../public/locales/de-DE/translation.json';
import translationFaIR from '@/../public/locales/fa-IR/translation.json';

const english = Object.fromEntries(Object.keys(translationFaIR).map((key) => [key, key]));

const resources = {
  "fa-IR": { translation: translationFaIR },
  en: { translation: english },
  "zh-CN": {
    translation: translationZhCN,
  },
  "de-DE": {
    translation: translationDeDE,
  }
};

// eslint-disable-next-line import/no-named-as-default-member
void i18n
  .use(detector)
  .use(initReactI18next)
  .init({
    resources,
    debug: false,
    fallbackLng: "fa-IR",
    supportedLngs: ["fa-IR", "en", "zh-CN", "de-DE"],
    detection: {
      order: ["localStorage"],
      caches: ["localStorage"],
    },
    keySeparator: false,
    nsSeparator: false, 
    interpolation: {
      escapeValue: false
    },

  });

// eslint-disable-next-line unicorn/prefer-export-from
export default i18n;
