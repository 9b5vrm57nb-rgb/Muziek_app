# Groef

Muziekapp in de browser: zoeken, afspelen, bewaren en afspeellijsten maken. Te installeren op je telefoon.

| Bron | Wat | Lengte |
| --- | --- | --- |
| Apple (iTunes Search API) | de grote commerciële catalogus | fragment van 30 seconden |
| Deezer | reserve wanneer Apple zoekopdrachten begrenst | fragment van 30 seconden |
| YouTube | hele nummers uit de catalogus, met eigen gratis API-sleutel | hele nummers |
| Audius | muziek die artiesten zelf gratis delen | hele nummers |

Hele nummers uit de commerciële catalogus vragen licenties van platenlabels. Die speelt de app daarom met de officiële YouTube-speler. Zonder sleutel linkt hij door naar YouTube, Spotify en Apple Music.

De sleutel vul je in de app in (Bibliotheek, Hele nummers via YouTube). Zet hem nooit in deze openbare code.

## Offline

Onder Bibliotheek, Op dit toestel, voeg je eigen muziekbestanden toe of bewaar je Audius-nummers die de artiest laat downloaden. Die spelen zonder internet en met het scherm uit. Fragmenten en YouTube kunnen dat niet.

## Starten

Geen installatie of build nodig:

    python3 -m http.server 8000

Open daarna http://localhost:8000. Bewaarde nummers en lijsten staan alleen in de browser van dat toestel.
