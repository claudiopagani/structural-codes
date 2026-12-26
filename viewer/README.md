# structural-codes-viewer

`structural-codes-viewer` è il package React per consultare il corpus
`structural-codes`. La stessa directory contiene l'applicazione standalone.

## Boundary

- `structural-codes`: corpus, schema, provenance e helper non React;
- `structural-codes-viewer`: viewer React, ricerca, navigazione, annotazioni,
  client lazy e generatore di artefatti;
- `viewer/app/`: composizione standalone non pubblicata nel package.

React e ReactDOM sono peer dependency. Il package non dipende a runtime da
Next/Vinext o `pdfjs-dist`.

## Viewer React

Installare i due package della stessa release in un progetto React 19:

```bash
npm install structural-codes@1.0.0 structural-codes-viewer@1.0.0
npx structural-codes-viewer --profile reader --versioned \
  --output public/data/codes --assets public/assets/structural-codes
```

```tsx
import { NormativeViewer, type AuxiliaryPanelContext } from "structural-codes-viewer";
import "structural-codes-viewer/styles.css";

function Panel({ context }: { context: AuxiliaryPanelContext }) {
  return <aside><button onClick={context.close}>Chiudi</button></aside>;
}

export function Normativa() {
  return <NormativeViewer
    defaultMode="combined"
    dataBaseUrl="/data/codes"
    assetsBaseUrl="/assets/structural-codes"
    auxiliaryPanel={(context) => <Panel context={context} />}
    auxiliaryPanelModes={["ntc", "circ", "combined"]}
  />;
}
```

`NormativeViewer` espone `dataBaseUrl`, `assetsBaseUrl`, `auxiliaryPanel`,
`AuxiliaryPanelContext`, controlli di visibilità del pannello e `annotationStore`.
Il pannello generico consente ai consumer di montare i propri componenti.
Navigazione, ricerca, annotazioni, note e segnalibri sono indipendenti dalla
composizione standalone. Sono pubblici anche `./annotations`, `./corpus-data`,
`./generate-artifacts` e `./styles.css`.

## Artefatti

```bash
npm --prefix viewer run sync:corpus
```

Dal repository, il comando genera manifest, indici, chunk e relazioni in
`viewer/public/data/codes/`. Il generatore legge il package `structural-codes`
installato e scrive i file generati nelle directory indicate.

- `--profile reader` genera chunk v3 con testo normalizzato, matematica e
  riferimenti alle pagine. Il profilo `editorial`, predefinito per la CLI,
  genera chunk v2 con testo raw ed evidence completa.
- `--versioned` scrive JSON e indici sotto un percorso associato al contenuto.
  Il nuovo `manifest.json` viene scritto dopo gli artefatti. Gli snapshot
  precedenti possono essere conservati dal deploy per le sessioni già aperte.
- `--compress`, con `--versioned`, produce copie Brotli e gzip accanto ai JSON.
  Il build standalone configura Vinext per servirle. Su altri host abilitare
  la negoziazione delle varianti sul server o sul CDN.

Quando si pubblicano i dati e le immagini in sottodirectory diverse, usare i
rispettivi URL in `dataBaseUrl` e `assetsBaseUrl`.

## Standalone

Avviare dalla radice del repository:

```bash
npm ci
npm run viewer:install
npm run dev
```

Il PDF ufficiale è un ausilio locale di debug e non entra nel build pubblico o
nel package.

## Sviluppo e verifica

I comandi di verifica del viewer si eseguono dalla radice:

```bash
npm run viewer:build
npm run viewer:test
npm run viewer:check
npm --prefix viewer run pack:verify
npm --prefix viewer run test:consumer
```

`viewer:check` costruisce app e libreria ed esegue i test del viewer e del boundary.
`pack:verify` mostra il contenuto del tarball. `test:consumer` verifica entrambi
i tarball installandoli in una nuova app Next. Esegue la CLI, controlla la
conservazione di una risorsa del consumer e recupera un paragrafo via HTTP.

Il tarball contiene soltanto `package-dist/`, README, licenza, notice e
manifest. Restano fuori `app/`, test, PDF, corpus completo, `.env` e output
standalone.
