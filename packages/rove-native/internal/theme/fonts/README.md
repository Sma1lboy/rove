# Embedded mono fonts

JetBrains Mono is @fontsource/jetbrains-mono 5.2.8 (SIL OFL 1.1, see
`JetBrainsMono-LICENSE.txt`). ONE TTF per weight 400, 500, 600 and 700 is
embedded; each merges the six fontsource unicode subsets (latin, latin-ext,
cyrillic, cyrillic-ext, greek, vietnamese) for that weight, done with
fontTools 4.69.1 and saved without WOFF2 compression because
`ui.RegisterFont` reads TTF/OTF data.

Maple Mono CJK comes from
`packages/rove-web/src/fonts/maple-mono-cn-{regular,bold}.woff2`
(@fontsource/maple-mono 5.3.0 CJK subset, SIL OFL 1.1, see
`MapleMono-LICENSE.txt`), decompressed with fontTools 4.69.1 to TTF.
Regular serves weights 400 and 500, bold serves 600 and 700, as in
`packages/rove-web/src/tailwind.css`, so both faces are registered under
`theme.MapleMonoFamily`; CJK advances are 1200/1000 em, exactly two
JetBrains Mono cells.
