# Tab Merger

Rozšíření pro Chrome a Brave, které uklidí přeplněné okno prohlížeče podle domén.

- najde domény se dvěma nebo více otevřenými panely,
- nabídne uživateli, které domény chce sloučit,
- vytvoří pro každou vybranou doménu samostatnou skupinu,
- uloží adresy panelů do místního úložiště,
- obnoví později celou relaci včetně jednotlivých skupin,
- sloučí existující skupiny se stejným názvem (např. tři skupiny „YouTube“) do jedné,
- automaticky převede relace ze starého YouTube Tab Shelf.

Duplicitní URL se ukládá jen jednou, ale všechny skutečně otevřené panely se seskupí. Data zůstávají pouze v daném profilu prohlížeče (`chrome.storage.local`) a přežijí jeho ukončení. Rozšíření nic neodesílá na internet.

## Instalace v Brave

1. Otevři `brave://extensions`.
2. Vpravo nahoře zapni **Režim pro vývojáře**.
3. Klikni na **Načíst rozbalené**.
4. Vyber tuto složku projektu.
5. Připni si **Tab Merger** na lištu.

V Chrome je postup stejný, jen začíná na `chrome://extensions`.

## Použití

Klikni na ikonu Tab Mergeru. Rozšíření nabídne domény, které mají v aktuálním okně alespoň dva panely. Zaškrtni požadované možnosti a zvol **Uložit a seskupit**. Každá doména vytvoří vlastní sbalenou skupinu bez počtu panelů v názvu.

Karta **Duplicitní skupiny** najde v aktuálním okně skupiny se stejným názvem. Tlačítko **Sloučit skupiny** přesune panely do skupiny s nejvíce panely a prázdné skupiny zmizí. Doménové seskupení navíc doplní existující skupinu se stejným názvem, takže duplicity už nevznikají.

Ve spodní části popupu lze uloženou relaci znovu otevřít nebo smazat. Při obnově vzniknou stejné doménové skupiny.

## Vývoj

Bez sestavování a externích závislostí:

```sh
npm test
npm run check
```
