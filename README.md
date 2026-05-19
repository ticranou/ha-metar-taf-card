# metar-taf-card

Custom Lovelace card pour Home Assistant qui reproduit l'affichage du site [metar-taf.com](https://metar-taf.com) : badge VFR/MVFR/IFR/LIFR, cadran combiné rose des vents + anémomètre avec piste orientée, graphique des couches nuageuses, sparklines historiques.

La card lit les attributs riches du sensor `sensor.metar_<icao>_raw` exposés par l'intégration [ha-metar-taf](https://github.com/ticranou/ha-metar-taf) — installer cette intégration en plus de la card.

## Installation

### Via HACS (recommandé)

1. HACS → **Frontend** → menu ⋮ en haut à droite → *Dépôts personnalisés*.
2. URL : `https://github.com/ticranou/ha-metar-taf-card`, catégorie : **Lovelace**, *Ajouter*.
3. Chercher **metar-taf-card** dans HACS et installer. HACS ajoute automatiquement la ressource Lovelace `/hacsfiles/ha-metar-taf-card/metar-taf-card.js`.
4. Vider le cache navigateur (Ctrl+Shift+R).

### Manuel

1. Copier `metar-taf-card.js` dans `/config/www/metar-taf-card/metar-taf-card.js`.
2. *Paramètres → Tableaux de bord → Ressources → + Ajouter une ressource*.
   - URL : `/local/metar-taf-card/metar-taf-card.js`
   - Type : **Module JavaScript**
3. Vider le cache navigateur.

## Pré-requis

L'intégration [ha-metar-taf](https://github.com/ticranou/ha-metar-taf) doit être installée et configurée — cette card n'a aucune utilité sans elle puisqu'elle consomme uniquement les attributs du sensor `*_raw` qu'elle expose.

## Utilisation

```yaml
type: custom:metar-taf-card
entity: sensor.metar_lfrk_raw
runways:
  - { name: "13/31",  heading: 130 }
  - { name: "13L/31R", heading: 130 }
default_runway: 0
show_taf: true
show_history: true
theme: auto
```

## Options

| Option | Type | Défaut | Description |
|---|---|---|---|
| `entity` | string | — | **Obligatoire.** Doit pointer sur un `sensor.metar_<icao>_raw`. |
| `runways` | list | `[]` | Liste de pistes : `name` (label) + `heading` (cap magnétique 0–359). |
| `default_runway` | int | `0` | Index de la piste sélectionnée par défaut. |
| `show_taf` | bool | `true` | Affiche le bloc TAF. |
| `show_history` | bool | `true` | Affiche les 4 sparklines historiques. |
| `theme` | `dark` \| `light` \| `auto` | `auto` | Force le thème ou suit celui de Home Assistant. |
| `combined_dial` | bool | `true` | Fusionne rose des vents + anémomètre dans un cadran unique. |
