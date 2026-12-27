# Third-party notices

Fontbend's own code is under the [MIT License](LICENSE). The parts below come from others and keep their own licenses.

| Component | Version | License | Source | Where |
|---|---|---|---|---|
| Recursive, Sans Linear cut, Basic Latin subset | 1.085 | SIL Open Font License 1.1 | [arrowtype/recursive](https://github.com/arrowtype/recursive), file from [google/fonts](https://github.com/google/fonts/tree/main/ofl/recursive) | `site/fonts/recursive-sans.<hash>.woff2`, license text in `site/fonts/OFL.txt` |
| Recursive, text cut (MONO 0.3, CASL 0.25) and mono cut (MONO 1, CASL 0.25), Latin-1, Latin Extended-A and punctuation subset | 1.085 | SIL Open Font License 1.1 | same as above | `preview/fonts/recursive-text.<hash>.woff2` and `preview/fonts/recursive-mono.<hash>.woff2`; the preview is served on top of `site/`, so `site/fonts/OFL.txt` comes with them |
| Recursive, the same text and mono cuts, for the app's interface | 1.085 | SIL Open Font License 1.1 | same as above | `app/fonts/recursive-text.<hash>.woff2` and `app/fonts/recursive-mono.<hash>.woff2`; the app ships the same license text in `app/public/catalog/recursive/OFL.txt` |

Recursive is instanced and subset by `scripts/build-site-font.py`. It declares no Reserved Font Name.

## Catalog fonts

The fonts people start from in the app. Each `.ttf` is an unchanged copy from google/fonts at the linked commit, with its own `OFL.txt`; none declares a Reserved Font Name, which `app/src/core/catalog.ts` checks. So a font made from one may keep its name, and the Download window says so; where the font carries a trademark line, a line under the name field says instead that the name is a trademark the license doesn't cover. Next to it, `<id>-name.<hash>.woff2` is a modified version under the same license: the font's default instance cut to the letters of its family name, so the font list can show each name in its own font. `<id>-first.<hash>.woff2` is another, with every axis kept, cut to the letters of the Latin samples, so a slow connection shows the sample before the whole font arrives.

<!-- catalog fonts: written by scripts/build-catalog.py -->
| Font | Version | License | Source | Where |
|---|---|---|---|---|
| Roboto Flex | 3.200 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/robotoflex) | `app/public/catalog/roboto-flex/`, license text in `OFL.txt` there |
| Recursive | 1.085 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/recursive) | `app/public/catalog/recursive/`, license text in `OFL.txt` there |
| Commissioner | 1.001 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/commissioner) | `app/public/catalog/commissioner/`, license text in `OFL.txt` there |
| Bricolage Grotesque | 1.001 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/bricolagegrotesque) | `app/public/catalog/bricolage-grotesque/`, license text in `OFL.txt` there |
| Instrument Sans | 1.000 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/instrumentsans) | `app/public/catalog/instrument-sans/`, license text in `OFL.txt` there |
| Nunito | 3.602 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/nunito) | `app/public/catalog/nunito/`, license text in `OFL.txt` there |
| Inter | 4.001 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/inter) | `app/public/catalog/inter/`, license text in `OFL.txt` there |
| Geologica | 1.010 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/geologica) | `app/public/catalog/geologica/`, license text in `OFL.txt` there |
| Science Gothic | 1.035 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/sciencegothic) | `app/public/catalog/science-gothic/`, license text in `OFL.txt` there |
| Literata | 3.103 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/literata) | `app/public/catalog/literata/`, license text in `OFL.txt` there |
| Fraunces | 1.000 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/fraunces) | `app/public/catalog/fraunces/`, license text in `OFL.txt` there |
| Playfair | 2.203 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/playfair) | `app/public/catalog/playfair/`, license text in `OFL.txt` there |
| Newsreader | 1.003 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/newsreader) | `app/public/catalog/newsreader/`, license text in `OFL.txt` there |
| Montagu Slab | 1.000 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/montaguslab) | `app/public/catalog/montagu-slab/`, license text in `OFL.txt` there |
| Big Shoulders | 2.002 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/bigshoulders) | `app/public/catalog/big-shoulders/`, license text in `OFL.txt` there |
| Shantell Sans | 1.011 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/shantellsans) | `app/public/catalog/shantell-sans/`, license text in `OFL.txt` there |
| Martian Mono | 1.000 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/martianmono) | `app/public/catalog/martian-mono/`, license text in `OFL.txt` there |
| JetBrains Mono | 2.211 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/jetbrainsmono) | `app/public/catalog/jetbrains-mono/`, license text in `OFL.txt` there |
| Sono | 2.112 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/sono) | `app/public/catalog/sono/`, license text in `OFL.txt` there |
| Caveat | 2.000 | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/06bfe0d62a98375cb09c942fa18e68bd32cff057/ofl/caveat) | `app/public/catalog/caveat/`, license text in `OFL.txt` there |
<!-- end of catalog fonts -->

## Fontbend's own fonts

The sixty-five fonts of `fonts/` were made with Fontbend. They are under MIT No Attribution (`fonts/LICENSE`), so anyone may use, change and sell them, without credit. The site serves them from `/catalog/<font>/` with their `LICENSE.txt`.

## Library fonts

The other fonts of the app's list. Their files are not in this repository: the deploy takes each unchanged from google/fonts at the commit `app/src/library.json` names, checks it against the SHA-256 there (`tools/fetch_library.py`) and serves it from `/catalog/<font>/` with its own `OFL.txt` beside it. Every one is under the SIL Open Font License 1.1 and none declares a Reserved Font Name; `scripts/build-library.py` leaves out any that does.

<!-- library fonts: written by scripts/build-library.py -->
| Font | Version | Copyright | Folder in google/fonts |
|---|---|---|---|
| Advent Pro | 3.000 | Copyright 2018 The Advent Pro Project Authors (https://github.com/googlefonts/Advent) | `ofl/adventpro` |
| Afacad | 1.000 | Copyright 2023 The Afacad Project Authors (https://github.com/Dicotype/Afacad) | `ofl/afacad` |
| Afacad Flux | 1.100 | Copyright 2023 The Afacad Project Authors (https://github.com/Dicotype/Afacad) | `ofl/afacadflux` |
| Agrave Pro | 1.100 | Copyright 2026 The Agràve Pro Project Authors (https://github.com/daanjobsis/agrave-pro) | `ofl/agravepro` |
| Agu Display | 1.103 | Copyright 2024 The Agu Display Project Authors (https://github.com/theseunbadejo/Agu-Display) | `ofl/agudisplay` |
| Akshar | 2.000 | Copyright 2026 The Akshar Type Project Authors (https://github.com/tallchai/akshar-type) | `ofl/akshar` |
| Akt | 1.100 | Copyright 2024 The Akt Project Authors (https://github.com/dimgrenev/akt) | `ofl/akt` |
| Alan Sans | 1.100 | Copyright 2025 The Alan Sans Project Authors (https://github.com/alan-eu/Alan-Sans) | `ofl/alansans` |
| Albert Sans | 1.025 | Copyright 2021 The Albert Sans Project Authors (https://github.com/usted/Albert-Sans) | `ofl/albertsans` |
| Alegreya | 2.009 | Copyright 2011 The Alegreya Project Authors (https://github.com/huertatipografica/Alegreya) | `ofl/alegreya` |
| Aleo | 2.001 | Copyright 2013 The Aleo Project Authors (https://github.com/AlessioLaiso/aleo) | `ofl/aleo` |
| Alexandria | 5.100 | Copyright 2022 The Alexandria Project Authors (https://github.com/Gue3bara/Alexandria) | `ofl/alexandria` |
| Alkatra | 1.100 | Copyright 2022 The Alkatra Project Authors (https://github.com/suman51284/Alkatra) | `ofl/alkatra` |
| Alumni Sans | 1.018 | Copyright 2015 The Alumni Sans Project Authors (https://github.com/googlefonts/alumni) | `ofl/alumnisans` |
| Alumni Sans SC | 1.018 | Copyright 2015 The Alumni Sans Project Authors (https://github.com/googlefonts/alumni) | `ofl/alumnisanssc` |
| Alyamama | 1.213 | Copyright 2025 The Alyamama Project Authors (https://github.com/Mestaratype/AlYamama) | `ofl/alyamama` |
| Amarna | 1.003 | Copyright 2025 The Amarna Project Authors (https://github.com/ijvanl/Amarna) | `ofl/amarna` |
| Anaheim | 2.001 | Copyright 2012 The Anaheim Project Authors (https://github.com/googlefonts/anaheimFont) | `ofl/anaheim` |
| Ancizar Sans | 8.100 | Copyright 2014 The Ancizar Sans Project Authors (https://github.com/UNAL-OMD/UNAL-Ancizar) | `ofl/ancizarsans` |
| Ancizar Serif | 8.100 | Copyright 2014 The Ancizar Serif Project Authors (https://github.com/UNAL-OMD/UNAL-Ancizar) | `ofl/ancizarserif` |
| Andada Pro | 3.003 | Copyright 2011 The Andada Pro Project Authors (https://github.com/huertatipografica/Andada) | `ofl/andadapro` |
| Anek Latin | 1.003 | Copyright 2021 The Anek Project Authors (https://github.com/EkType/Anek) | `ofl/aneklatin` |
| Antonio | 1.002 | Copyright 2013 The Antonio Project Authors (https://github.com/googlefonts/antonioFont) | `ofl/antonio` |
| Anuphan | 3.002 | Copyright 2019 The Anuphan Project Authors (https://github.com/cadsondemak/Anuphan) | `ofl/anuphan` |
| Anybody | 1.114 | Copyright 2020 The Anybody Project Authors (https://github.com/Etcetera-Type-Co/Anybody) | `ofl/anybody` |
| AR One Sans | 1.001 | Copyright 2018 The AR One Project Authors (https://github.com/niteeshy/ar-one-sans) | `ofl/aronesans` |
| Archivo | 2.001 | Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo) | `ofl/archivo` |
| Archivo Narrow | 3.002 | Copyright 2019 The Archivo Narrow Project Authors (https://github.com/Omnibus-Type/ArchivoNarrow) | `ofl/archivonarrow` |
| Arima | 1.101 | Copyright 2020 The Arima Project Authors (https://github.com/NDISCOVER/Arima-Font) | `ofl/arima` |
| Arimo | 1.341 | Copyright 2020 The Arimo Project Authors (https://github.com/googlefonts/arimo) | `ofl/arimo` |
| Asap | 3.002 | Copyright 2018 The Asap Project Authors (https://github.com/Omnibus-Type/Asap) | `ofl/asap` |
| Asap Sharp | 3.002 | Copyright 2026 The Asap Sharp Project Authors (https://github.com/Omnibus-Type/Asap_Sharp) | `ofl/asapsharp` |
| Atkinson Hyperlegible Mono | 2.001 | Copyright 2020-2024 The Atkinson Hyperlegible Mono Project Authors (https://github.com/googlefonts/atkinson-hyperlegible-next-mono) | `ofl/atkinsonhyperlegiblemono` |
| Atkinson Hyperlegible Next | 2.001 | Copyright 2020-2024 The Atkinson Hyperlegible Next Project Authors (https://github.com/googlefonts/atkinson-hyperlegible-next) | `ofl/atkinsonhyperlegiblenext` |
| Azeret Mono | 1.002 | Copyright 2021 The Azeret Project Authors (https://github.com/displaay/azeret) | `ofl/azeretmono` |
| Ballet | 1.100 | Copyright 2020 The Ballet Project Authors (https://github.com/Omnibus-Type/Ballet) | `ofl/ballet` |
| Baloo 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/baloo2` |
| Baloo Bhai 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/baloobhai2` |
| Baloo Bhaijaan 2 | 1.701 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/baloobhaijaan2` |
| Baloo Bhaina 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/baloobhaina2` |
| Baloo Chettan 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/baloochettan2` |
| Baloo Da 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/balooda2` |
| Baloo Paaji 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/baloopaaji2` |
| Baloo Tamma 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/balootamma2` |
| Baloo Tammudu 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/balootammudu2` |
| Baloo Thambi 2 | 1.700 | Copyright 2019 The Baloo 2 Project Authors (https://github.com/EkType/Baloo2) | `ofl/baloothambi2` |
| Baskervville | 1.100 | Copyright 2018 The Baskervville Project Authors (https://github.com/anrt-type/ANRT-Baskervville) | `ofl/baskervville` |
| Baskervville SC | 1.100 | Copyright 2018 The Baskervville Project Authors (https://github.com/anrt-type/ANRT-Baskervville) | `ofl/baskervvillesc` |
| Beiruti | 1.41 | Copyright 2024 The Beiruti Project Authors (https://github.com/googlefonts/beiruti) | `ofl/beiruti` |
| Besley | 2.001 | Copyright 2020 The Besley Project Authors (https://github.com/indestructible-type/Besley) | `ofl/besley` |
| Big Shoulders Display | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersdisplay` |
| Big Shoulders Display SC | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersdisplaysc` |
| Big Shoulders Inline | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersinline` |
| Big Shoulders Inline Display | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersinlinedisplay` |
| Big Shoulders Inline Display SC | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersinlinedisplaysc` |
| Big Shoulders Inline Text | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersinlinetext` |
| Big Shoulders Inline Text SC | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersinlinetextsc` |
| Big Shoulders Stencil | 2.001 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersstencil` |
| Big Shoulders Stencil Display | 2.001 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersstencildisplay` |
| Big Shoulders Stencil Display SC | 2.001 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersstencildisplaysc` |
| Big Shoulders Stencil Text | 2.001 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersstenciltext` |
| Big Shoulders Stencil Text SC | 2.001 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshouldersstenciltextsc` |
| Big Shoulders Text | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshoulderstext` |
| Big Shoulders Text SC | 2.002 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) | `ofl/bigshoulderstextsc` |
| BioRhyme | 1.600 | Copyright 2016 The BioRhyme Project Authors (https://github.com/aoifemooney/makingbiorhyme) | `ofl/biorhyme` |
| Bitcount | 1.0 | Copyright 2024 The Bitcount Project Authors (https://github.com/petrvanblokland/TYPETR-Bitcount) | `ofl/bitcount` |
| Bitcount Grid Double | 1.001 | Copyright 2024 The Bitcount Project Authors (https://github.com/petrvanblokland/TYPETR-Bitcount) | `ofl/bitcountgriddouble` |
| Bitcount Grid Single | 1.0 | Copyright 2024 The Bitcount Project Authors (https://github.com/petrvanblokland/TYPETR-Bitcount) | `ofl/bitcountgridsingle` |
| Bitcount Prop Double | 1.0 | Copyright 2024 The Bitcount Project Authors (https://github.com/petrvanblokland/TYPETR-Bitcount) | `ofl/bitcountpropdouble` |
| Bitcount Prop Single | 1.0 | Copyright 2024 The Bitcount Project Authors (https://github.com/petrvanblokland/TYPETR-Bitcount) | `ofl/bitcountpropsingle` |
| Bitcount Single | 1.0 | Copyright 2024 The Bitcount Project Authors (https://github.com/petrvanblokland/TYPETR-Bitcount) | `ofl/bitcountsingle` |
| Bodoni Moda | 2.005 | Copyright 2020 The Bodoni Moda Project Authors (https://github.com/indestructible-type/Bodoni) | `ofl/bodonimoda` |
| Bodoni Moda SC | 2.005 | Copyright 2020 The Bodoni Moda Project Authors (https://github.com/indestructible-type/Bodoni) | `ofl/bodonimodasc` |
| Briem Hand | 1.004 | Copyright 2019 The Briem Hand Project Authors (https://github.com/SorkinType/Briem-Hand) | `ofl/briemhand` |
| Brygada 1918 | 3.006 | Copyright 2020 The Brygada 1918 Project Authors (https://github.com/kosmynkab/Brygada-1918) | `ofl/brygada1918` |
| Buenard | 2.000 | Copyright 2024 The Buenard Project Authors (https://github.com/googlefonts/buenard) | `ofl/buenard` |
| Cabin | 3.001 | Copyright 2018 The Cabin Project Authors (https://github.com/impallari/Cabin) | `ofl/cabin` |
| Cairo | 3.130 | Copyright 2009 The Cairo Project Authors (https://github.com/Gue3bara/Cairo) | `ofl/cairo` |
| Capriola | 1.007 | Copyright 2025 The Capriola Project Authors (https://github.com/SorkinType/Capriola-VF) | `ofl/capriola` |
| Castoro | 3.000 | Copyright 2020 The Castoro Project Authors (https://github.com/TiroTypeworks/Castoro) | `ofl/castoro` |
| Catamaran | 2.000 | Copyright 2020 The Catamaran Project Authors (https://github.com/VanillaandCream/Catamaran-Tamil) | `ofl/catamaran` |
| Cause | 1.000 | Copyright 2025 The Cause Project Authors (https://github.com/xconsau/Cause) | `ofl/cause` |
| Changa | 3.003 | Copyright 2018 The Changa Project Authors (https://github.com/eliheuer/changa-vf) | `ofl/changa` |
| Chivo | 2.002 | Copyright 2019 The Chivo Project Authors (https://github.com/Omnibus-Type/Chivo) | `ofl/chivo` |
| Chivo Mono | 1.008 | Copyright 2018 The Chivo Project Authors (https://github.com/Omnibus-Type/Chivo) | `ofl/chivomono` |
| Cinzel | 2.000 | Copyright 2020 The Cinzel Project Authors (https://github.com/NDISCOVER/Cinzel) | `ofl/cinzel` |
| Clarity City | 1.000 | Copyright 2019 The Clarity City Project Authors (https://github.com/googlefonts/clarity-city) | `ofl/claritycity` |
| Comme | 1.000 | Copyright 2014 The Comme Project Authors (https://github.com/googlefonts/comme) | `ofl/comme` |
| Cormorant | 4.000 | Copyright 2015 The Cormorant Project Authors (github.com/CatharsisFonts/Cormorant) | `ofl/cormorant` |
| Crimson Pro | 1.003 | Copyright 2018 The Crimson Pro Project Authors (https://github.com/Fonthausen/CrimsonPro) | `ofl/crimsonpro` |
| Danfo | 1.000 | Copyright 2024 The Tac Project Authors (https://github.com/Afrotype/Danfo) | `ofl/danfo` |
| Darker Grotesque | 1.000 | Copyright 2019 The Darker Grotesque Project Authors (https://github.com/bettergui/DarkerGrotesque) | `ofl/darkergrotesque` |
| DM Sans | 4.004 | Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts) | `ofl/dmsans` |
| Dosis | 3.002 | Copyright 2011 The Dosis Project Authors (https://github.com/googlefonts/dosis-vf) | `ofl/dosis` |
| Doto | 1.000 | Copyright 2024-2024 The Doto Project Authors (https://github.com/oliverlalan/Doto) | `ofl/doto` |
| DynaPuff | 2.000 | Copyright 2021 The DynaPuff Project Authors (https://github.com/googlefonts/dynapuff) | `ofl/dynapuff` |
| Eczar | 2.000 | Copyright 2014 The Eczar Project Authors (https://github.com/rosettatype/eczar) | `ofl/eczar` |
| Edu AU VIC WA NT Hand | 1.001 | Copyright 2023 The VIC WA NT School Hand Australia Project Authors (https://github.com/SorkinType/VICWANTSchoolhandAustralia) | `ofl/eduauvicwanthand` |
| Edu AU VIC WA NT Pre | 1.001 | Copyright 2023 The VIC WA NT School Hand Australia Project Authors (https://github.com/SorkinType/VICWANTSchoolhandAustralia) | `ofl/eduauvicwantpre` |
| El Messiri | 2.020 | Copyright 2015 The El Messiri Project Authors (https://github.com/Gue3bara/El-Messiri) | `ofl/elmessiri` |
| Elms Sans | 1.061 | Copyright 2025 The Elms Sans Project Authors (https://github.com/mara-aa/elms-sans.git) | `ofl/elmssans` |
| Epilogue | 2.112 | Copyright 2020 The Epilogue Project Authors (https://github.com/Etcetera-Type-Co/Epilogue) | `ofl/epilogue` |
| Epunda Sans | 2.205 | Copyright 2024 The Epunda Sans Project Authors (https://github.com/typofactur/epundasans.git) | `ofl/epundasans` |
| Epunda Slab | 1.103 | Copyright 2023 The Epunda Slab Project Authors (https://github.com/typofactur/epundaslab.git) | `ofl/epundaslab` |
| Estedad | 8.5 | Copyright 2026 The Estedad Project Authors (https://github.com/aminabedi68/Estedad) | `ofl/estedad` |
| Exo | 2.001 | Copyright 2017 The Exo Project Authors (https://github.com/NDISCOVER/Exo-1.0) | `ofl/exo` |
| Exo 2 | 2.010 | Copyright 2013 The Exo 2 Project Authors (https://github.com/googlefonts/Exo-2.0) | `ofl/exo2` |
| Familjen Grotesk | 2.002 | Copyright 2021 The Familjen Grotesk Project Authors (https://github.com/Familjen-Sthlm/Familjen-Grotesk) | `ofl/familjengrotesk` |
| Faustina | 1.200 | Copyright 2019 The Faustina Project Authors (https://github.com/Omnibus-Type/Faustina) | `ofl/faustina` |
| Figtree | 2.002 | Copyright 2022 The Figtree Project Authors (https://github.com/erikdkennedy/figtree) | `ofl/figtree` |
| Finlandica | 1.064 | Copyright 2015 The Finlandica Project Authors (https://github.com/HelsinkiTypeStudio/Finlandica) | `ofl/finlandica` |
| Finlandica Headline | 3.103 | Copyright 2015 The Finlandica Project Authors (https://github.com/HelsinkiTypeStudio/Finlandica) | `ofl/finlandicaheadline` |
| Finlandica Text | 3.103 | Copyright 2015 The Finlandica Project Authors (https://github.com/HelsinkiTypeStudio/Finlandica) | `ofl/finlandicatext` |
| Fira Code | 5.002 | Copyright 2014-2020 The Fira Code Project Authors (https://github.com/tonsky/FiraCode) | `ofl/firacode` |
| Firjar | 2.971 | Copyright 2025 The Firjar Project Authors (https://github.com/Mestaratype/Firjar) | `ofl/firjar` |
| Frank Ruhl Libre | 6.004 | Copyright 2015 The Frank Ruhl Libre Project Authors (https://github.com/fontef/frankruhllibre) | `ofl/frankruhllibre` |
| Funnel Display | 1.000 | Copyright 2023 The Funnel Project Authors (https://github.com/Dicotype/Funnel) | `ofl/funneldisplay` |
| Funnel Sans | 1.000 | Copyright 2023 The Funnel Project Authors (https://github.com/Dicotype/Funnel) | `ofl/funnelsans` |
| Fustat | 1.010 | Copyright 2022 The Fustat Project Authors (https://github.com/Kief-Type-Foundry/Fustat) | `ofl/fustat` |
| Gabarito | 1.000 | Copyright 2023 The Gabarito Project Authors (https://github.com/naipefoundry/gabarito) | `ofl/gabarito` |
| Gantari | 1.000 | Copyright 2022 The Gantari Project Authors (https://github.com/Lafontype/Gantari) | `ofl/gantari` |
| Geist | 1.800 | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font) | `ofl/geist` |
| Geist Mono | 1.701 | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git) | `ofl/geistmono` |
| Gelasio | 1.008 | Copyright 2022 The Gelasio Project Authors (https://github.com/SorkinType/Gelasio) | `ofl/gelasio` |
| Gemunu Libre | 1.100 | Copyright 2021 The Gemunu Libre Project Authors (https://github.com/mooniak/gemunu-libre-font/) | `ofl/gemunulibre` |
| Genos | 1.010 | Copyright 2011 The Genos Project Authors (https://github.com/googlefonts/genos) | `ofl/genos` |
| Geom | 1.102 | Copyright 2022 The Geom Project Authors (https://github.com/ThanosPoulakidas/Geom) | `ofl/geom` |
| Geomini | 1.000 | Copyright 2026 The Geomini Project Authors (https://github.com/fontbob/geomini) | `ofl/geomini` |
| Georama | 1.001 | Copyright 2020 The Georama Project Authors (http://github.com/productiontype/georama) | `ofl/georama` |
| Glory | 1.011 | Copyright 2016-2020 The Glory Project Authors (https://github.com/googlefonts/glory) | `ofl/glory` |
| Gluten | 1.300 | Copyright 2020 The Gluten Project Authors (https://github.com/Etcetera-Type-Co/Gluten) | `ofl/gluten` |
| Golos Text | 2.004 | Copyright 2019 The Golos Text Project Authors (https://github.com/googlefonts/golos-text) | `ofl/golostext` |
| Google Sans Code | 6.001 | Copyright 2025 The Google Sans Code Project Authors (github.com/googlefonts/googlesans-code) | `ofl/googlesanscode` |
| Grandstander | 1.200 | Copyright 2020 The Grandstander Project Authors (https://github.com/Etcetera-Type-Co/Grandstander) | `ofl/grandstander` |
| Grenze | 1.003 | Copyright 2019, The Grenze Project Authors (https://github.com/Omnibus-Type/Grenze) | `ofl/grenze` |
| Grenze Gotisch | 1.002 | Copyright 2020 The Grenze Gotisch Project Authors (https://github.com/Omnibus-Type/Grenze-Gotisch) | `ofl/grenzegotisch` |
| Handjet | 2.003 | Copyright 2018 The Handjet Project Authors (https://github.com/rosettatype/Handjet/) | `ofl/handjet` |
| Hanken Grotesk | 3.013 | Copyright 2021 The Hanken Grotesk Project Authors (https://github.com/marcologous/hanken-grotesk) | `ofl/hankengrotesk` |
| Hedvig Letters Serif | 1.001 | Copyright 2023 The Hedvig Letters Project Authors (https://github.com/KanonFoundry/HedvigLetters) | `ofl/hedviglettersserif` |
| Heebo | 3.100 | Copyright 2014 The Heebo Project Authors (https://github.com/OdedEzer/heebo) | `ofl/heebo` |
| Hepta Slab | 1.102 | Copyright 2018 The Hepta Slab Project Authors (https://github.com/mjlagattuta/Hepta-Slab) | `ofl/heptaslab` |
| Host Grotesk | 1.003 | Copyright 2023 The Host Grotesk Project Authors (https://github.com/Element-Type/HostGrotesk) | `ofl/hostgrotesk` |
| Ibarra Real Nova | 2.000 | Copyright 2007 The Ibarra Real Nova Project Authors (https://github.com/googlefonts/ibarrareal) | `ofl/ibarrarealnova` |
| Imbue | 1.102 | Copyright 2020 The Imbue Project Authors (https://github.com/Etcetera-Type-Co/Imbue) | `ofl/imbue` |
| Inclusive Sans | 2.004 | Copyright 2024 The Inclusive Sans Project Authors (https://github.com/LivKing/Inclusive-Sans) | `ofl/inclusivesans` |
| Inconsolata | 3.001 | Copyright 2006 The Inconsolata Project Authors (https://github.com/cyrealtype/Inconsolata) | `ofl/inconsolata` |
| Inter Tight | 3.004 | Copyright 2022 The Inter Project Authors (https://github.com/rsms/inter-tight) | `ofl/intertight` |
| Jaro | 1.000 | Copyright 2023 The Jaro Project Authors (https://github.com/agyeiarcher/Jaro) | `ofl/jaro` |
| Jost | 3.710 | Copyright 2020 The Jost Project Authors (https://github.com/indestructible-type/Jost) | `ofl/jost` |
| Jura | 5.106 | Copyright 2019 The Jura Project Authors (https://github.com/ossobuffo/jura) | `ofl/jura` |
| Kalnia | 1.105 | Copyright 2022 The Kalnia Project Authors (https://github.com/fridamedrano/Kalnia-Typeface.git) | `ofl/kalnia` |
| Kameron | 1.100 | Copyright 2011 The Kameron Project Authors (https://github.com/googlefonts/kameronFont) | `ofl/kameron` |
| Karla | 2.004 | Copyright 2019 The Karla Project Authors (https://github.com/googlefonts/karla) | `ofl/karla` |
| Kode Mono | 2.002 | Copyright 2023 The Kode Mono Project Authors (https://github.com/isaozler/kode-mono) | `ofl/kodemono` |
| Kripa | 1.000 | Copyright 2026 The Kripa Type Project Authors (https://github.com/kedar9/kripa) | `ofl/kripa` |
| Kufam | 1.301 | Copyright 2019 The Kufam Project Authors (https://github.com/originaltype/kufam) | `ofl/kufam` |
| Kumbh Sans | 1.005 | Copyright 2020 The KumbhSans Project Authors (https://github.com/xconsau/KumbhSans) | `ofl/kumbhsans` |
| Labrada | 1.000 | Copyright 2022 The Labrada Project Authors (https://github.com/Omnibus-Type/Labrada) | `ofl/labrada` |
| League Gothic | 2.001 | Copyright 2020 The League Gothic Project Authors (https://github.com/theleagueof/league-gothic) | `ofl/leaguegothic` |
| League Spartan | 2.002 | Copyright 2020 The League Spartan Project Authors (https://github.com/theleagueof/league-spartan) | `ofl/leaguespartan` |
| Lemonada | 4.005 | Copyright 2011 The Lemonada Project Authors (https://github.com/Gue3bara/Lemonada) | `ofl/lemonada` |
| Libre Bodoni | 2.005 | Copyright 2012 The Libre Bodoni Project Authors (https://github.com/googlefonts/Libre-Bodoni/) | `ofl/librebodoni` |
| Libre Caslon Condensed | 2.000 | Copyright 2020 The Libre Caslon Condensed Project Authors (https://github.com/ertekinno/libre-caslon-condensed) | `ofl/librecasloncondensed` |
| Libre Caslon Text | 2.000 | Copyright 2020 The Libre Caslon Text Project Authors (https://github.com/thundernixon/Libre-Caslon) | `ofl/librecaslontext` |
| Libre Franklin | 3.000 | Copyright 2020 The Libre Franklin Project Authors (https://github.com/googlefonts/Libre-Franklin) | `ofl/librefranklin` |
| Lilex | 2.621 | Copyright 2019 The Lilex Project Authors (https://github.com/mishamyrt/Lilex) | `ofl/lilex` |
| M PLUS Code Latin | 1.100 | Copyright 2021 The M+ FONTS Project Authors (https://github.com/coz-m/MPLUS_FONTS) | `ofl/mpluscodelatin` |
| Madhuban | 1.003 | Copyright 2024 The Madhuban Project Authors (https://github.com/magictype/madhuban) | `ofl/madhuban` |
| Manrope | 4.505 | Copyright 2019 The Manrope Project Authors (https://github.com/googlefonts/manrope) | `ofl/manrope` |
| Manuale | 1.002 | Copyright 2019 The Manuale Project Authors (https://github.com/Omnibus-Type/Manuale) | `ofl/manuale` |
| Marhey | 1.000 | Copyright 2022 The Marhey Project Authors (https://github.com/namelatype/Marhey) | `ofl/marhey` |
| Markazi Text | 1.001 | Copyright 2017 The Markazi Text Project Authors (https://github.com/BornaIz/markazitext) | `ofl/markazitext` |
| Miranda Sans | 1.000 | Copyright 2025 The Miranda Sans Project Authors (https://github.com/maxthunberg/miranda-sans/) | `ofl/mirandasans` |
| Miriam Libre | 2.000 | Copyright 2023 The Miriam Libre Project Authors (https://github.com/simoncozens/Miriam-Libre/) | `ofl/miriamlibre` |
| Moderustic | 2.120 | Copyright 2021 The Moderustic Project Authors (https://github.com/Tural/Moderustic) | `ofl/moderustic` |
| Mohave | 2.003 | Copyright 2019 The Mohave Project Authors (https://github.com/tokotype/Mohave-Typefaces) | `ofl/mohave` |
| Momo Trust Sans | 1.000 | Copyright 2024 The Momo Trust Project Authors (https://github.com/typeassociates/MomoTrustSans) | `ofl/momotrustsans` |
| Monda | 2.200 | Copyright 2021 The Monda Project Authors (https://github.com/googlefonts/mondaFont) | `ofl/monda` |
| Montserrat | 9.000 | Copyright 2011 The Montserrat Project Authors (https://github.com/JulietaUla/Montserrat) | `ofl/montserrat` |
| Mozilla Headline | 1.000 | Copyright 2025 The Mozilla Headline Project Authors (https://github.com/mozilla/mozilla-type-family/) | `ofl/mozillaheadline` |
| Mozilla Text | 1.000 | Copyright 2025 The Mozilla Text Project Authors (https://github.com/mozilla/mozilla-type-family/) | `ofl/mozillatext` |
| Mulish | 3.603 | Copyright 2016 The Mulish Project Authors (https://github.com/googlefonts/mulish) | `ofl/mulish` |
| Murecho | 1.010 | Copyright 2021 The Murecho Project Authors (https://github.com/positype/Murecho-Project) | `ofl/murecho` |
| MuseoModerno | 1.003 | Copyright 2020 The MuseoModerno Project Authors (https://github.com/Omnibus-Type/MuseoModerno) | `ofl/museomoderno` |
| Nata Sans | 1.001 | Copyright 2025 The Nata Sans Project Authors (https://github.com/dnlzqn/nata-sans) | `ofl/natasans` |
| National Park | 1.009 | Copyright 2024 The National Park Project Authors (https://github.com/benhoepner/National-Park) | `ofl/nationalpark` |
| Nevermind | 1.000 | Copyright 2025 The Nevermind Project Authors (https://github.com/xmindltd/nevermind) | `ofl/nevermind` |
| Noto Kufi Arabic | 2.109 | Copyright 2019-2022 Google LLC. All Rights Reserved. | `ofl/notokufiarabic` |
| Noto Naskh Arabic | 2.021 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic) | `ofl/notonaskharabic` |
| Noto Nastaliq Urdu | 3.009 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/nastaliq) | `ofl/notonastaliqurdu` |
| Noto Rashi Hebrew | 1.007 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/hebrew) | `ofl/notorashihebrew` |
| Noto Sans Adlam | 3.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/adlam) | `ofl/notosansadlam` |
| Noto Sans Adlam Unjoined | 3.003 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/adlam) | `ofl/notosansadlamunjoined` |
| Noto Sans Arabic | 2.012 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic) | `ofl/notosansarabic` |
| Noto Sans Armenian | 2.008 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/armenian) | `ofl/notosansarmenian` |
| Noto Sans Balinese | 2.006 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/balinese) | `ofl/notosansbalinese` |
| Noto Sans Bamum | 2.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/bamum) | `ofl/notosansbamum` |
| Noto Sans Bassa Vah | 2.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/bassa-vah) | `ofl/notosansbassavah` |
| Noto Sans Bengali | 3.011 | Copyright 2025 The Noto Project Authors (https://github.com/notofonts/bengali) | `ofl/notosansbengali` |
| Noto Sans Canadian Aboriginal | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/canadian-aboriginal) | `ofl/notosanscanadianaboriginal` |
| Noto Sans Cham | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/cham) | `ofl/notosanscham` |
| Noto Sans Cherokee | 2.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/cherokee) | `ofl/notosanscherokee` |
| Noto Sans Devanagari | 2.007 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/devanagari) | `ofl/notosansdevanagari` |
| Noto Sans Ethiopic | 2.102 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/ethiopic) | `ofl/notosansethiopic` |
| Noto Sans Georgian | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/georgian) | `ofl/notosansgeorgian` |
| Noto Sans Gujarati | 2.106 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/gujarati) | `ofl/notosansgujarati` |
| Noto Sans Gunjala Gondi | 1.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/gunjala-gondi) | `ofl/notosansgunjalagondi` |
| Noto Sans Gurmukhi | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/gurmukhi) | `ofl/notosansgurmukhi` |
| Noto Sans Hanifi Rohingya | 2.102 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/hanifi-rohingya) | `ofl/notosanshanifirohingya` |
| Noto Sans Hebrew | 3.001 | Copyright 2024 The Noto Project Authors (https://github.com/notofonts/hebrew) | `ofl/notosanshebrew` |
| Noto Sans Javanese | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/javanese) | `ofl/notosansjavanese` |
| Noto Sans Kannada | 2.006 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/kannada) | `ofl/notosanskannada` |
| Noto Sans Kawi | 1.000 | Copyright 2023 The Noto Project Authors (https://github.com/notofonts/kawi) | `ofl/notosanskawi` |
| Noto Sans Kayah Li | 2.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/kayah-li) | `ofl/notosanskayahli` |
| Noto Sans Khmer | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/khmer) | `ofl/notosanskhmer` |
| Noto Sans Lao | 2.003 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/lao) | `ofl/notosanslao` |
| Noto Sans Lao Looped | 1.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/lao) | `ofl/notosanslaolooped` |
| Noto Sans Lisu | 2.102 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/lisu) | `ofl/notosanslisu` |
| Noto Sans Malayalam | 2.104 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/malayalam) | `ofl/notosansmalayalam` |
| Noto Sans Medefaidrin | 1.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/medefaidrin) | `ofl/notosansmedefaidrin` |
| Noto Sans Meetei Mayek | 2.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/meetei-mayek) | `ofl/notosansmeeteimayek` |
| Noto Sans Myanmar | 2.107 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/myanmar) | `ofl/notosansmyanmar` |
| Noto Sans Nag Mundari | 1.001 | Copyright 2023 The Noto Project Authors (https://github.com/notofonts/nag-mundari) | `ofl/notosansnagmundari` |
| Noto Sans New Tai Lue | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/new-tai-lue) | `ofl/notosansnewtailue` |
| Noto Sans NKo Unjoined | 2.004 | Copyright 2023 The Noto Project Authors (https://github.com/notofonts/nko) | `ofl/notosansnkounjoined` |
| Noto Sans Ol Chiki | 2.003 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/ol-chiki) | `ofl/notosansolchiki` |
| Noto Sans Oriya | 2.007 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/oriya) | `ofl/notosansoriya` |
| Noto Sans Sinhala | 2.006 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/sinhala) | `ofl/notosanssinhala` |
| Noto Sans Sora Sompeng | 2.101 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/sora-sompeng) | `ofl/notosanssorasompeng` |
| Noto Sans Sundanese | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/sundanese) | `ofl/notosanssundanese` |
| Noto Sans Syriac | 3.000 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/syriac) | `ofl/notosanssyriac` |
| Noto Sans Syriac Eastern | 3.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/syriac) | `ofl/notosanssyriaceastern` |
| Noto Sans Syriac Western | 3.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/syriac) | `ofl/notosanssyriacwestern` |
| Noto Sans Tai Tham | 2.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/tai-tham) | `ofl/notosanstaitham` |
| Noto Sans Tamil | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/tamil) | `ofl/notosanstamil` |
| Noto Sans Tangsa | 1.506 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/tangsa) | `ofl/notosanstangsa` |
| Noto Sans Telugu | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/telugu) | `ofl/notosanstelugu` |
| Noto Sans Thaana | 3.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/thaana) | `ofl/notosansthaana` |
| Noto Sans Thai | 2.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/thai) | `ofl/notosansthai` |
| Noto Sans Thai Looped | 2.000 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/thai) | `ofl/notosansthailooped` |
| Noto Sans Vithkuqi | 1.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/vithkuqi) | `ofl/notosansvithkuqi` |
| Noto Serif Armenian | 2.008 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/armenian) | `ofl/notoserifarmenian` |
| Noto Serif Bengali | 3.000 | Copyright 2025 The Noto Project Authors (https://github.com/notofonts/bengali) | `ofl/notoserifbengali` |
| Noto Serif Devanagari | 2.006 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/devanagari) | `ofl/notoserifdevanagari` |
| Noto Serif Ethiopic | 2.102 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/ethiopic) | `ofl/notoserifethiopic` |
| Noto Serif Georgian | 2.003 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/georgian) | `ofl/notoserifgeorgian` |
| Noto Serif Gujarati | 2.106 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/gujarati) | `ofl/notoserifgujarati` |
| Noto Serif Gurmukhi | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/gurmukhi) | `ofl/notoserifgurmukhi` |
| Noto Serif Hebrew | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/hebrew) | `ofl/notoserifhebrew` |
| Noto Serif Kannada | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/kannada) | `ofl/notoserifkannada` |
| Noto Serif Khmer | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/khmer) | `ofl/notoserifkhmer` |
| Noto Serif Khojki | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/khojki) | `ofl/notoserifkhojki` |
| Noto Serif Lao | 2.003 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/lao) | `ofl/notoseriflao` |
| Noto Serif Malayalam | 2.104 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/malayalam) | `ofl/notoserifmalayalam` |
| Noto Serif NP Hmong | 1.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/nyiakeng-puachue-hmong) | `ofl/notoserifnphmong` |
| Noto Serif Oriya | 1.051 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/oriya) | `ofl/notoseriforiya` |
| Noto Serif Sinhala | 2.007 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/sinhala) | `ofl/notoserifsinhala` |
| Noto Serif Tamil | 2.004 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/tamil) | `ofl/notoseriftamil` |
| Noto Serif Telugu | 2.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/telugu) | `ofl/notoseriftelugu` |
| Noto Serif Thai | 2.002 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/thai) | `ofl/notoserifthai` |
| Noto Serif Toto | 2.003 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/toto) | `ofl/notoseriftoto` |
| Noto Serif Vithkuqi | 1.005 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/vithkuqi) | `ofl/notoserifvithkuqi` |
| Noto Serif Yezidi | 1.001 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/yezidi) | `ofl/notoserifyezidi` |
| Noto Traditional Nushu | 2.003 | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/nushu) | `ofl/nototraditionalnushu` |
| Nunito Sans | 3.101 | Copyright 2016 The Nunito Sans Project Authors (https://github.com/Fonthausen/NunitoSans) | `ofl/nunitosans` |
| Ojuju | 1.000 | Copyright 2024 The Ojuju Project Authors (https://github.com/jobosonchisa/ojuju) | `ofl/ojuju` |
| Onest | 2.001 | Copyright 2021 The Onest Project Authors (https://github.com/simpals/onest) | `ofl/onest` |
| Open Sans | 3.003 | Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans) | `ofl/opensans` |
| Oswald | 4.103 | Copyright 2016 The Oswald Project Authors (https://github.com/googlefonts/OswaldFont) | `ofl/oswald` |
| Outfit | 1.100 | Copyright 2021 The Outfit Project Authors (https://github.com/Outfitio/Outfit-Fonts) | `ofl/outfit` |
| Overpass | 4.000 | Copyright 2021 The Overpass Project Authors (https://github.com/RedHatOfficial/Overpass) | `ofl/overpass` |
| Overpass Mono | 4.000 | Copyright 2021 The Overpass Project Authors (https://github.com/RedHatOfficial/Overpass) | `ofl/overpassmono` |
| Oxanium | 2.000 | Copyright 2019 The Oxanium Project Authors (https://github.com/sevmeyer/oxanium) | `ofl/oxanium` |
| Parastoo | 3.000 | Copyright 2016 The Parastoo Project Authors (https://github.com/googlefonts/parastoo-font) | `ofl/parastoo` |
| Parkinsans | 1.000 | Copyright 2024 The Parkinsans Project Authors (https://github.com/redstonedesign/parkinsans) | `ofl/parkinsans` |
| Pathway Extreme | 1.001 | Copyright 2019 The Pathway Extreme Project Authors (https://github.com/etunni/Pathway-Variable-Font) | `ofl/pathwayextreme` |
| Petrona | 2.001 | Copyright 2019 The Petrona Project Authors (https://github.com/RingoSeeber/Petrona) | `ofl/petrona` |
| Phudu | 1.005 | Copyright 2022 The Phudu Project Authors (https://github.com/duongtrtype/DTPhudu) | `ofl/phudu` |
| Piazzolla | 2.005 | Copyright 2018 The Piazzolla Project Authors (https://github.com/huertatipografica/piazzolla) | `ofl/piazzolla` |
| Pixelify Sans | 1.000 | Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans) | `ofl/pixelifysans` |
| Platypi | 1.200 | Copyright 2024 The Platypi Project Authors (https://github.com/d-sargent/platypi) | `ofl/platypi` |
| Playpen Sans | 2.000 | Copyright 2023 The Playpen Sans Project Authors (https://github.com/TypeTogether/Playpen-Sans) | `ofl/playpensans` |
| Playpen Sans Arabic | 2.000 | Copyright 2023 The Playpen Sans Project Authors (https://github.com/TypeTogether/Playpen-Sans) | `ofl/playpensansarabic` |
| Playpen Sans Deva | 2.000 | Copyright 2023 The Playpen Sans Project Authors (https://github.com/TypeTogether/Playpen-Sans) | `ofl/playpensansdeva` |
| Playpen Sans Hebrew | 2.000 | Copyright 2023 The Playpen Sans Project Authors (https://github.com/TypeTogether/Playpen-Sans) | `ofl/playpensanshebrew` |
| Playpen Sans Thai | 2.000 | Copyright 2023 The Playpen Sans Project Authors (https://github.com/TypeTogether/Playpen-Sans) | `ofl/playpensansthai` |
| Playwrite AR | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritear` |
| Playwrite AT | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteat` |
| Playwrite AU NSW | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteaunsw` |
| Playwrite AU QLD | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteauqld` |
| Playwrite AU SA | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteausa` |
| Playwrite AU TAS | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteautas` |
| Playwrite AU VIC | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteauvic` |
| Playwrite BE VLG | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritebevlg` |
| Playwrite BE WAL | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritebewal` |
| Playwrite BR | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritebr` |
| Playwrite CA | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteca` |
| Playwrite CL | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritecl` |
| Playwrite CO | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteco` |
| Playwrite CU | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritecu` |
| Playwrite CZ | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritecz` |
| Playwrite DE Grund | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritedegrund` |
| Playwrite DE LA | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritedela` |
| Playwrite DE SAS | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritedesas` |
| Playwrite DE VA | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritedeva` |
| Playwrite DK Loopet | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritedkloopet` |
| Playwrite DK Uloopet | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritedkuloopet` |
| Playwrite ES | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritees` |
| Playwrite ES Deco | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteesdeco` |
| Playwrite FR Moderne | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritefrmoderne` |
| Playwrite FR Trad | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritefrtrad` |
| Playwrite GB J | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritegbj` |
| Playwrite GB S | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritegbs` |
| Playwrite HR | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritehr` |
| Playwrite HR Lijeva | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritehrlijeva` |
| Playwrite HU | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritehu` |
| Playwrite ID | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteid` |
| Playwrite IE | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteie` |
| Playwrite IN | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritein` |
| Playwrite IS | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteis` |
| Playwrite IT Moderna | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteitmoderna` |
| Playwrite IT Trad | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteittrad` |
| Playwrite MX | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritemx` |
| Playwrite NG Modern | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritengmodern` |
| Playwrite NL | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritenl` |
| Playwrite NO | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteno` |
| Playwrite NZ | 1.004 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritenz` |
| Playwrite NZ Basic | 1.004 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritenzbasic` |
| Playwrite PE | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritepe` |
| Playwrite PL | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritepl` |
| Playwrite PT | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritept` |
| Playwrite RO | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritero` |
| Playwrite SK | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritesk` |
| Playwrite TZ | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritetz` |
| Playwrite US Modern | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteusmodern` |
| Playwrite US Trad | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteustrad` |
| Playwrite VN | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwritevn` |
| Playwrite ZA | 1.003 | Copyright 2023 The Playwrite Project Authors (https://github.com/TypeTogether/Playwrite) | `ofl/playwriteza` |
| Pliant | 1.000 | Copyright 2025 The Pliant Project Authors (https://github.com/TheJonassss/Pliant) | `ofl/pliant` |
| Plus Jakarta Sans | 2.071 | Copyright 2020 The Plus Jakarta Sans Project Authors (https://github.com/tokotype/PlusJakartaSans) | `ofl/plusjakartasans` |
| Podkova | 2.103 | Copyright 2011 The Podkova Project Authors (https://github.com/cyrealtype/Podkova) | `ofl/podkova` |
| Poltawski Nowy | 1.001 | Copyright 2020 The Poltawski Nowy Project Authors (https://github.com/kosmynkab/Poltawski-Nowy) | `ofl/poltawskinowy` |
| Pontano Sans | 2.001 | Copyright 2012 The Pontano Sans Project Authors (https://github.com/googlefonts/PontanoSansFont) | `ofl/pontanosans` |
| Public Sans | 2.001 | Copyright 2015 The Public Sans Project Authors (https://github.com/uswds/public-sans) | `ofl/publicsans` |
| Radio Canada | 2.104 | Copyright 2017 The Radio-Canada Project Authors (https://github.com/cbcrc/radiocanadafonts) | `ofl/radiocanada` |
| Radio Canada Big | 1.001 | Copyright 2022 The Radio Canada Big Project Authors (https://github.com/googlefonts/radiocanadadisplay) | `ofl/radiocanadabig` |
| Rasa | 2.004 | Copyright 2015 The Yrsa-Rasa Project Authors (https://github.com/rosettatype/yrsa-rasa/) | `ofl/rasa` |
| Red Hat Display | 1.030 | Copyright 2024 The Red Hat Project Authors (https://github.com/RedHatOfficial/RedHatFont) | `ofl/redhatdisplay` |
| Red Hat Mono | 1.030 | Copyright 2024 The Red Hat Project Authors (https://github.com/RedHatOfficial/RedHatFont) | `ofl/redhatmono` |
| Red Hat Text | 1.030 | Copyright 2024 The Red Hat Project Authors (https://github.com/RedHatOfficial/RedHatFont) | `ofl/redhattext` |
| Red Rose | 2.000 | Copyright 2018 The Red Rose Project Authors (https://github.com/magictype/redrose) | `ofl/redrose` |
| Reddit Mono | 1.014 | Copyright (c) 2020-2023, Reddit, Inc. (https://github.com/reddit/redditsans) | `ofl/redditmono` |
| Reddit Sans | 1.014 | Copyright (c) 2020-2023, Reddit, Inc. (https://github.com/reddit/redditsans) | `ofl/redditsans` |
| Reddit Sans Condensed | 1.014 | Copyright (c) 2020-2023, Reddit, Inc. (https://github.com/reddit/redditsans) | `ofl/redditsanscondensed` |
| REM | 1.005 | Copyright 2019 The REM Project Authors (https://github.com/octaviopardo/REM) | `ofl/rem` |
| Rethink Sans | 1.001 | Copyright 2022 The Rethink Sans Project Authors (https://github.com/hans-thiessen/Rethink-Sans) | `ofl/rethinksans` |
| Roboto | 3.015 | Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic) | `ofl/roboto` |
| Roboto Mono | 3.001 | Copyright 2015 The Roboto Mono Project Authors (https://github.com/googlefonts/robotomono) | `ofl/robotomono` |
| Rokkitt | 3.103 | Copyright 2016 The Rokkit Project Authors (https://github.com/googlefonts/RokkittFont) | `ofl/rokkitt` |
| Rosario | 1.201 | Copyright 2019 The Rosario Project Authors (https://github.com/Omnibus-Type/Rosario) | `ofl/rosario` |
| Rubik | 2.300 | Copyright 2015 The Rubik Project Authors (https://github.com/googlefonts/rubik) | `ofl/rubik` |
| Ruda | 2.001 | Copyright 2019 The Ruda Project Authors (https://github.com/marmonsalve/Ruda-new) | `ofl/ruda` |
| Saira | 1.101 | Copyright 2020 The Saira Project Authors (https://github.com/Omnibus-Type/Saira) | `ofl/saira` |
| Saira Stencil | 1.101 | Copyright 2020 The Saira Project Authors (https://github.com/Omnibus-Type/Saira) | `ofl/sairastencil` |
| Sansita Swashed | 1.003 | Copyright 2020 The Sansita Swashed Project Authors (https://github.com/Omnibus-Type/Sansita-Swashed) | `ofl/sansitaswashed` |
| Savate | 2.000 | Copyright 2024 The Savate Project Authors (https://github.com/maxesnee/savate) | `ofl/savate` |
| Schibsted Grotesk | 1.100 | Copyright 2023 The Schibsted-Grotesk Project Authors (https://github.com/schibsted/schibsted-grotesk) | `ofl/schibstedgrotesk` |
| Scoutie Sans | 1.003 | Copyright 2026 The Scoutie Sans Project Authors (https://github.com/sursly/scoutie) | `ofl/scoutiesans` |
| Sen | 2.000 | Copyright 2023 The Sen Project Authors (https://github.com/philatype/Sen/) | `ofl/sen` |
| Signika | 2.003 | Copyright 2018 The Signika Project Authors (https://github.com/googlefonts/Signika). | `ofl/signika` |
| Signika Negative | 2.001 | Copyright 2018 The Signika Project Authors (https://github.com/googlefonts/Signika). | `ofl/signikanegative` |
| Smooch Sans | 1.010 | Copyright 2016 The Smooch Sans Project Authors (https://github.com/googlefonts/smooch-sans) | `ofl/smoochsans` |
| SN Pro | 1.005 | Copyright 2024 The SN Pro Project Authors (https://github.com/supernotes/sn-pro) | `ofl/snpro` |
| Sofia Sans | 4.101 | Copyright 2019 The Sofia Sans Project Authors (https://github.com/lettersoup/Sofia-Sans) | `ofl/sofiasans` |
| Sofia Sans Condensed | 4.101 | Copyright 2019 The Sofia Sans Project Authors (https://github.com/lettersoup/Sofia-Sans) | `ofl/sofiasanscondensed` |
| Sofia Sans Extra Condensed | 4.101 | Copyright 2019 The Sofia Sans Project Authors (https://github.com/lettersoup/Sofia-Sans) | `ofl/sofiasansextracondensed` |
| Sofia Sans Semi Condensed | 4.101 | Copyright 2019 The Sofia Sans Project Authors (https://github.com/lettersoup/Sofia-Sans) | `ofl/sofiasanssemicondensed` |
| Sometype Mono | 1.001 | Copyright 2018 The Sometype Mono Project Authors (https://github.com/googlefonts/sometype-mono) | `ofl/sometypemono` |
| Sora | 2.000 | Copyright 2019 The Sora Project Authors (https://github.com/sora-xor/sora-font) | `ofl/sora` |
| Sour Gummy | 1.000 | Copyright 2018 The Sour Gummy Project Authors (https://github.com/eifetx/Sour-Gummy-Fonts) | `ofl/sourgummy` |
| Space Grotesk | 2.000 | Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) | `ofl/spacegrotesk` |
| Special Gothic | 1.011 | Copyright 2023 The Special Gothic Project Authors (https://github.com/AlistairMcCready/Special-Gothic/) | `ofl/specialgothic` |
| Spline Sans | 1.001 | Copyright 2021 The Spline Sans Project Authors (https://github.com/SorkinType/SplineSans) | `ofl/splinesans` |
| Spline Sans Mono | 1.004 | Copyright 2022 The Spline Sans Mono Project Authors (https://github.com/SorkinType/SplineSansMono) | `ofl/splinesansmono` |
| Stack Sans Headline | 1.000 | Copyright 2025 The Stack Sans Project Authors (https://github.com/DylanYoungKoto/Stack-Sans) | `ofl/stacksansheadline` |
| Stack Sans Notch | 1.000 | Copyright 2025 The Stack Sans Project Authors (https://github.com/DylanYoungKoto/Stack-Sans) | `ofl/stacksansnotch` |
| Stack Sans Text | 1.000 | Copyright 2025 The Stack Sans Project Authors (https://github.com/DylanYoungKoto/Stack-Sans) | `ofl/stacksanstext` |
| Stick No Bills | 2.000 | Copyright 2021 The Stick No Bills Project Authors (https://github.com/mooniak/stick-no-bills-font) | `ofl/sticknobills` |
| Strichpunkt Sans | 1.000 | Copyright 2026 The Strichpunkt Sans Project Authors (https://github.com/strichpunkt-design/Strichpunkt_Sans) | `ofl/strichpunktsans` |
| SUSE | 2.001 | Copyright 2025 The SUSE Project Authors (https://github.com/SUSE/suse-font) | `ofl/suse` |
| SUSE Mono | 2.001 | Copyright 2025 The SUSE Project Authors (https://github.com/SUSE/suse-font) | `ofl/susemono` |
| Syne | 2.200 | Copyright 2019 The Syne Project Authors (https://gitlab.com/bonjour-monde/fonderie/syne-typeface) | `ofl/syne` |
| TASA Explorer | 2.011 | Copyright 2022-2025 The TASA Typeface Collection Project Authors (https://github.com/localremotetw/TASA-Typeface-Collection) | `ofl/tasaexplorer` |
| TASA Orbiter | 2.011 | Copyright 2022-2025 The TASA Typeface Collection Project Authors (https://github.com/localremotetw/TASA-Typeface-Collection) | `ofl/tasaorbiter` |
| Teachers | 1.001 | Copyright 2023 The Teachers Project Authors (https://github.com/chankfonts/Teachers-fonts) | `ofl/teachers` |
| Teko | 2.000 | Copyright 2023 The Teko Project Authors (https://www.github.com/googlefonts/teko) | `ofl/teko` |
| Tektur | 1.005 | Copyright 2023 The Tektur Project Authors (https://www.github.com/hyvyys/Tektur) | `ofl/tektur` |
| Texturina | 1.002 | Copyright 2020 The Texturina Project Authors (https://github.com/Omnibus-Type/Texturina) | `ofl/texturina` |
| TikTok Sans | 4.000 | Copyright 2024 TikTok Inc. (https://github.com/tiktok/TikTokSans) | `ofl/tiktoksans` |
| Tilt Neon | 1.000 | Copyright 2019 The Tilt Project Authors (https://github.com/googlefonts/Tilt-Fonts) | `ofl/tiltneon` |
| Tilt Prism | 1.000 | Copyright 2019 The Tilt Project Authors (https://github.com/googlefonts/Tilt-Fonts) | `ofl/tiltprism` |
| Tilt Warp | 1.000 | Copyright 2019 The Tilt Project Authors (https://github.com/googlefonts/Tilt-Fonts) | `ofl/tiltwarp` |
| Tiny5 | 2.007 | Copyright 2026 The Tiny5 Project Authors (https://github.com/Gissio/font_Tiny5) | `ofl/tiny5` |
| Tiny5 Duo | 2.007 | Copyright 2026 The Tiny5 Project Authors (https://github.com/Gissio/font_tiny5) | `ofl/tiny5duo` |
| Tourney | 1.015 | Copyright 2020 The Tourney Project Authors (https://github.com/Etcetera-Type-Co/Tourney) | `ofl/tourney` |
| Trispace | 1.210 | Copyright 2020 The Trispace Project Authors (https://github.com/Etcetera-Type-Co/Trispace) | `ofl/trispace` |
| Truculenta | 1.002 | Copyright 2020 The Truculenta Project Authors (https://github.com/Omnibus-Type/Truculenta) | `ofl/truculenta` |
| Unbounded | 1.701 | Copyright 2022 The Unbounded Project Authors (https://github.com/googlefonts/unbounded) | `ofl/unbounded` |
| Urbanist | 1.303 | Copyright 2021 The Urbanist Project Authors (https://github.com/coreyhu/Urbanist) | `ofl/urbanist` |
| Valley Sans | 1.001 | Copyright 2026 The Valley Sans Project Authors (https://github.com/HelsinkiTypeStudio/valley-sans) | `ofl/valleysans` |
| Varta | 1.004 | Copyright 2019 The Varta Project Authors (https://github.com/SorkinType/Varta) | `ofl/varta` |
| Vazirmatn | 33.003 | Copyright 2015 The Vazirmatn Project Authors (https://github.com/rastikerdar/vazirmatn) | `ofl/vazirmatn` |
| Vend Sans | 1.611 | Copyright 2025 The Vend Sans Project Authors (https://github.com/ktkm/Vend-Sans) | `ofl/vendsans` |
| Victor Mono | 1.561 | Copyright 2023 The Victor Mono Project Authors (https://github.com/rubjo/victor-mono-font) | `ofl/victormono` |
| Vollkorn | 5.001 | Copyright 2018 The Vollkorn Project Authors (https://github.com/FAlthausen/Vollkorn-Typeface) | `ofl/vollkorn` |
| Winky Rough | 1.206 | Copyright 2024 The Winky Rough Project Authors (https://github.com/typofactur/winkyrough) | `ofl/winkyrough` |
| Winky Sans | 1.205 | Copyright 2024 The Winky Sans Project Authors (https://github.com/typofactur/winkysans) | `ofl/winkysans` |
| Wittgenstein | 1.500 | Copyright 2024 The Wittgenstein Project Authors (https://github.com/jrgdrs/Wittgenstein) | `ofl/wittgenstein` |
| Wix Madefor Display | 3.100 | Copyright 2021 The Wix Madefor Project Authors (https://github.com/wix/wixmadefor/) | `ofl/wixmadefordisplay` |
| Wix Madefor Text | 3.100 | Copyright 2021 The Wix Madefor Project Authors (https://github.com/wix/wixmadefor/) | `ofl/wixmadefortext` |
| Work Sans | 2.012 | Copyright 2019 The Work Sans Project Authors (https://github.com/weiweihuanghuang/Work-Sans) | `ofl/worksans` |
| Xmind | 1.001 | Copyright 2025 The Xmind Project Authors (https://github.com/lamzhonghang/xmind) | `ofl/xmind` |
| Yaldevi | 1.100 | Copyright 2021 The Yaldevi Project Authors (https://github.com/mooniak/yaldevi-font) | `ofl/yaldevi` |
| Yanone Kaffeesatz | 2.003 | Copyright 2010 The Yanone Kaffeesatz Project Authors (https://github.com/yanone/kaffeesatz) | `ofl/yanonekaffeesatz` |
| Yrsa | 2.004 | Copyright 2015 The Yrsa-Rasa Project Authors (https://github.com/rosettatype/yrsa-rasa/) | `ofl/yrsa` |
| Ysabeau | 2.002 | Copyright 2023 The Ysabeau Project Authors (https://github.com/CatharsisFonts/Ysabeau) | `ofl/ysabeau` |
| Ysabeau Infant | 2.002 | Copyright 2023 The Ysabeau Project Authors (https://github.com/CatharsisFonts/Ysabeau) | `ofl/ysabeauinfant` |
| Ysabeau Office | 2.002 | Copyright 2023 The Ysabeau Project Authors (https://github.com/CatharsisFonts/Ysabeau) | `ofl/ysabeauoffice` |
| Ysabeau SC | 2.002 | Copyright 2023 The Ysabeau Project Authors (https://github.com/CatharsisFonts/Ysabeau) | `ofl/ysabeausc` |
<!-- end of library fonts -->

## Microsoft Store badge

`app/public/store-badge-dark.svg` and `app/public/store-badge-light.svg` are Microsoft's "Download from the Microsoft Store" badge, downloaded unaltered from `get.microsoft.com/images/` as [apps.microsoft.com/badge](https://apps.microsoft.com/badge) generates it. They are Microsoft trademarks, not under Fontbend's license; the app and the About page serve their own copies because the site loads nothing from other servers.

## App libraries

Code from these packages is served with the app and runs in the user's browser.

| Library | Version | License | Source | Where |
|---|---|---|---|---|
| harfbuzzjs, the `harfbuzz-subset.wasm` and `harfbuzz.wasm` builds | 1.6.4 | MIT | [harfbuzz/harfbuzzjs](https://github.com/harfbuzz/harfbuzzjs) | makes the font files people download (`app/src/core/harfbuzz.ts`) and sets the text of an SVG picture (`app/src/core/shaper.ts`); both are inside `fontbend.mjs` too, which prints the license with `licenses`; license text in `app/public/licenses/harfbuzz.txt` |
| HarfBuzz, compiled into those wasm files | 15.0.0 | Old MIT | [harfbuzz/harfbuzz](https://github.com/harfbuzz/harfbuzz) at the commit harfbuzzjs 1.6.4 pins | same files as above, with its copyright notice |
| woff2-encoder | 2.0.0 | MIT | [itskyedo/woff2-encoder](https://github.com/itskyedo/woff2-encoder) | makes the WOFF2 files people download (`app/src/ui/woff2.worker.ts`); license text in `app/public/licenses/woff2.txt` |
| WOFF2, compiled into woff2-encoder | commit 4721483 (2022) | MIT | [google/woff2](https://github.com/google/woff2) | same file as above |
| Brotli, compiled into woff2-encoder | 1.0.3 | MIT | [google/brotli](https://github.com/google/brotli) | same file as above |

woff2-encoder also carries Brotli's decoder, whose versions before 1.0.9 mishandle some crafted input (CVE-2020-8927). Fontbend only encodes fonts it has just made and never decodes WOFF2 with it.

## Build tools

These run on the developer's computer and in CI to check and build Fontbend; none of their code is in what the site serves.

| Tool | Version | License | Source |
|---|---|---|---|
| TypeScript | 7.0.2 | Apache-2.0 | [microsoft/TypeScript](https://github.com/microsoft/TypeScript) |
| Vite | 8.3.8 | MIT | [vitejs/vite](https://github.com/vitejs/vite) |
| Vitest | 5.1.1 | MIT | [vitest-dev/vitest](https://github.com/vitest-dev/vitest) |
| Wrangler | 4.162.0 | MIT OR Apache-2.0 | [cloudflare/workers-sdk](https://github.com/cloudflare/workers-sdk) |
| OpenType Sanitizer (opentype-sanitizer, Python) | 9.2.0 | BSD-3-Clause | [googlefonts/ots-python](https://github.com/googlefonts/ots-python), pinned by hash in `tools/requirements-ots.txt` |

Their own dependencies are permissive too, except lightningcss (MPL-2.0), the CSS minifier Vite brings, and the libvips binaries (LGPL-3.0) in sharp, which Wrangler brings. They only run while building or uploading the site, so their licenses set no duty on Fontbend. `tools/check_licenses.py` reads the license file of every installed package and fails on anything else.
