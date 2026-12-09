# Slokgat 2.2.0

Een zwart gat met een vlammende rand slokt 's avonds een stad op. Je begint klein bij pionnen en brandkranen, groeit via auto's en bussen en slokt uiteindelijk hele huizen op. Voor spelers vanaf 6 jaar, op iPad of computer.

## Zo speel je
- **Eten en groeien**: sleep met je vinger en het gat volgt. Alles wat helemaal in het gat past, slok je op. Met punten groei je in zes trappen.
- **Gevaren**: bommen, stekelballen en patrouilles laten je krimpen als je ze te klein opslokt. Wacht tot je groot genoeg bent.
- **Rivalen**: in elk level jagen 3 computergaten mee (vanaf de Industriewijk 4). Ze slokken ook op. Ben jij groter, dan slok je ze op. Zijn zij groter, dan word je opgeslokt en begin je opnieuw.
- **Klok**: linksboven zie je altijd hoeveel tijd er nog is. De laatste 10 seconden kleurt hij rood en tikt hij.
- **Sterren**: hoe meer je opslokt, hoe meer sterren (1 tot 3).
- **Bazen**: elk vijfde level staat er een reuzenobject (tank, robot, hijskraan). Slok het op als je groot genoeg bent.

Er zijn 20 levels in 4 wijken: Havenwijk, Oude Stad, Industriewijk en Villapark.

## Samen spelen (2 tot 4 spelers, elk op een eigen toestel)
Zitten jullie op **hetzelfde wifi**? Tik allemaal op **Samen spelen**: het eerste toestel maakt het spel, de anderen zien "Spel gevonden" en tikken op **Doe mee**. Niet op hetzelfde wifi? Dan krijgt de gastheer een code van 3 dieren plus een QR-code; de anderen kiezen dezelfde dieren of scannen de QR. De gastheer kiest de soort spel en het level en tikt op Start. Er is internet nodig.
- **Vanzelf verder**: na de uitslag start na 6 seconden vanzelf de volgende ronde (gehaald: volgend level, anders nog een keer), zonder opnieuw te verbinden.
- **Even weg?** Scherm op slot of app gewisseld: je toestel verbindt vanzelf opnieuw en je krijgt je eigen gat terug.
- **Tegen elkaar**: alle gaten in één stad. Een groter gat slokt een kleiner gat op. Wie opgeslokt wordt, raakt de helft van zijn punten kwijt en komt na 3 seconden klein terug. Meeste punten als de tijd om is, wint.
- **Samen**: haal samen de sterren van een gewoon level, de punten tellen op. Jullie slokken elkaar niet op. Een rivaal die je opslokt, kost de helft van je punten, en na 3 seconden ben je klein terug.

## Lokaal draaien
```
py -3 -m http.server 8806 --bind 127.0.0.1
```
Open daarna http://127.0.0.1:8806/. Tests: `npm test`. Publiceren: `py -3 tests/publish_pages.py`.

Versie 2.2.0 (staat in `js/versie.js`; `sw.js` volgt dezelfde versie).
