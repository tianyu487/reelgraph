# Translating the README

`README.zh-CN.md` is the source. Each translation is a complete, faithful translation of it, kept in step when the
source changes.

| File | Language |
| --- | --- |
| `README.md` | English (GitHub's default page) |
| `README.zh-CN.md` | 简体中文 (source) |
| `README.zh-TW.md` | 繁體中文 (made from the source with OpenCC `s2twp`, then read through) |
| `README.ja.md` | 日本語 |
| `README.ko.md` | 한국어 |
| `README.es.md` | Español |
| `README.fr.md` | Français |
| `README.de.md` | Deutsch |

Rules:

- Translate everything: prose, headings, lists, tables, image alt text, and comments inside code blocks.
- Keep exactly: code, identifiers, commands, file paths, URLs, option names, numbers and units, image paths, the
  badge, and the order and level of every heading and section. Do not add, drop, summarise or reorder content.
- Text that is a literal string in the program (a message `check` prints, a Chinese label in the editor's default
  language) stays as written in the code; where a reader needs its meaning, add a short translation in parentheses.
  The editor has an English mode (the EN / 中 button), so name buttons by their English label where the source names
  a Chinese one.
- Cross-references to sections by name (「参与开发」) use the translated section heading.
- Links to files that exist only in Chinese (`CHANGELOG.md`) get a note such as "(in Chinese)".
- The first line after the title is the language bar; the file's own language is bold, the others are links:
  `[English](README.md) | **简体中文** | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)`
- Use the terms usual in that language's software documentation; keep "ReelGraph", "canvas.json", product names and
  journal names as they are.
