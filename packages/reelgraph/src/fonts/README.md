# Arimo symbols

`arimo-math-wght-normal.woff2` and `arimo-math-wght-italic.woff2` hold the characters of Arimo that the
fontsource subsets leave out: superscript and subscript characters, letterlike symbols (℃, Å, ℓ),
fractions, arrows, mathematical operators (≤ ≥ ≈ ≠ ≡ ∞ ∂ ∆ ∑ ∏ √ ∫) and geometric shapes (■ □ ▲ ● ○).
Without them these characters came from Noto Sans SC, larger and heavier than the text around them.

Made from Arimo 1.33 (Google Fonts, as packaged in `@expo-google-fonts/arimo` 0.4.3): the 400 and 700
static masters, subset to these characters and joined into a variable font (wght 400–700) with fontTools
4.67 (`varLib.build`). Licence: SIL Open Font License 1.1 (OFL.txt), Copyright 2020 The Arimo Project
Authors (https://github.com/googlefonts/arimo).

unicode-range: U+2070-2071,U+2074-208E,U+2090-209C,U+2100-2101,U+2103-2109,U+210E,U+2114,U+2117-2118,U+211E-2121,U+2123,U+2125-2127,U+2129-212B,U+212E,U+2132,U+2135-214F,U+2153-2154,U+215B-215E,U+2184,U+2190,U+2192,U+2194-2195,U+21A8,U+2202,U+2206,U+220F,U+2211,U+2219-221A,U+221E-221F,U+2229,U+222B,U+2248,U+2260-2261,U+2264-2265,U+2302,U+2310,U+2320-2321,U+25A0-25A1,U+25AA-25AC,U+25B2,U+25BA,U+25BC,U+25C4,U+25CA-25CB,U+25CF,U+25D8-25D9,U+25E6,U+263A-263C,U+2640,U+2642,U+2660,U+2663,U+2665-2666,U+266A-266B,U+266F

# Noto Sans Math symbols

`noto-sans-math-symbols.woff2` holds the maths characters that neither Arimo nor Noto Sans SC has: ∼ ≃ ≅ ∗ ∘ ∓
ℏ ⟨ ⟩ ≻ ≺ ⊤ ∃ ⊆ ⊇ ↦ ≜ ⌊ ⌋ ⌈ ⌉ ∪ ∉ ⟶ ⟹ ↪ ⋆ ↻ ↺ and others, and the script, double-struck and fraktur letters
(\mathcal, \mathbb, \mathfrak: U+1D49C–1D56B, U+1D7D8–1D7E1 and their letterlike-block forms ℬ ℝ ℭ …, which
are taken out of Arimo's range above so that one alphabet comes from one font). It is registered as one more
file of the Arimo family, after Arimo's own, so a character comes from it only where Arimo has none.

Made from Noto Sans Math (`@fontsource/noto-sans-math` 5.3.1, weight 400) with fontTools 4.67 `pyftsubset`
(no layout features, no hinting). Licence: SIL Open Font License 1.1 (OFL.txt), Copyright 2022 The Noto
Project Authors (https://github.com/notofonts/math).

unicode-range: U+2102,U+210A-210D,U+210F-2112,U+2115,U+2119-211D,U+2124,U+2128,U+212C-212D,U+212F-2131,U+2133-2134,U+2196-2199,U+21A6,U+21AA,U+21BA-21BB,U+21C4,U+21C6,U+21CC,U+21DD,U+2203-2204,U+2209,U+220B,U+2213,U+2216-2218,U+2220,U+2223-2224,U+222A,U+2234-2235,U+223C,U+2243,U+2245,U+2254,U+225C,U+2272-2273,U+227A-227B,U+2282-2283,U+2286-2287,U+228A-228B,U+228E,U+2293-2294,U+2296,U+2298,U+22A2-22A4,U+22A8,U+22B8,U+22C6,U+2308-230B,U+25B3,U+25BD,U+27E6-27E9,U+27F5-27F9,U+2AAF-2AB0,U+1D49C,U+1D49E-1D49F,U+1D4A2,U+1D4A5-1D4A6,U+1D4A9-1D4AC,U+1D4AE-1D4B9,U+1D4BB,U+1D4BD-1D4C3,U+1D4C5-1D4CF,U+1D504-1D505,U+1D507-1D50A,U+1D50D-1D514,U+1D516-1D51C,U+1D51E-1D539,U+1D53B-1D53E,U+1D540-1D544,U+1D546,U+1D54A-1D550,U+1D552-1D56B,U+1D7D8-1D7E1
