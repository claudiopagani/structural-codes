# Release npm

`structural-codes` e `structural-codes-viewer` hanno lo stesso numero di
versione. Il tag Git `v<versione>` identifica i sorgenti della coppia di
package. Le versioni del corpus, degli schemi e degli artefatti rimangono
indipendenti. Il manifest del corpus registra lo stato della revisione
editoriale.

## Preparare la release

Con Node.js 22.13+ nel ramo 22 oppure Node.js 24+:

```bash
npm ci
npm run viewer:install
```

Per il gate locale, se PDF e campioni verificati sono assenti, acquisirli dal
registro e generare l’evidence richiesta da `fixtures/evidence/official-page-samples.v1.json`:

```bash
npm run acquire:source -- --source gu-so8-2018-ntc --download
npm run acquire:source -- --source circ-7-2019 --download
npm run acquire:source -- --source gu-sg69-2023-dm-ntc-amendment --download
npm run extract:evidence -- --source gu-so8-2018-ntc --pages 58-58
npm run extract:evidence -- --source circ-7-2019 --pages 55-55
```

## Costruire e verificare

```bash
npm run release:verify -- --pack-destination ./tmp/release-1.0.0
```

Il gate valida le fonti e il corpus, verifica i campioni locali, esegue lint,
typecheck, test e audit di produzione. Verifica gli inventari dei due tarball
reali e prova gli stessi file in consumer temporanei. L’app Next importa il
viewer e le annotazioni, genera gli artefatti e serve un paragrafo via HTTP.
La directory di destinazione riceve la coppia solo dopo il completamento dei
controlli. Usare una nuova directory per ogni esecuzione.

La CI verifica il codice su Linux con Node 22 e 24, e su Windows e macOS con
Node 24. Su Node 24 prova anche i due tarball. Per la verifica dei soli package,
con le dipendenze già installate, è disponibile `npm run release:verify:packages`.
Il gate completo con PDF ed evidence si esegue localmente.

Il tarball core contiene build ESM, tipi, corpus, schemi, registro, README,
licenza e notice. Il tarball viewer contiene il componente React, le
annotazioni, gli stili e il generatore con i relativi tipi e documentazione.

## Pubblicare da GitHub Actions

In **Settings → Trusted publishing** di entrambi i package su npmjs.com,
autorizzare GitHub Actions per l'utente `claudiopagani`, repository
`structural-codes` e file `publish-npm.yml`. Abilitare **npm publish**.
La configurazione richiede la 2FA di un maintainer npm.
[Guida npm al Trusted Publishing](https://docs.npmjs.com/trusted-publishers/).

Dopo il completamento della CI del tag, pubblicare la release stabile su
GitHub. Il workflow **Publish npm** usa i due tarball prodotti da quella CI.
Per un tag precedente al workflow, come `v1.0.0`, dopo aver pubblicato la
release GitHub avviare **Publish npm** dal ramo `master` con il tag della
release e l'opzione `publish` attiva. Con `publish` disattivata il workflow
verifica i tarball senza inviarli a npm.

## Pubblicare i tarball da terminale

Per la 1.0.0, usare i file prodotti dal gate completo sul commit destinato al tag
`v1.0.0`:

```bash
npm publish ./tmp/release-1.0.0/structural-codes-1.0.0.tgz --tag latest
npm publish ./tmp/release-1.0.0/structural-codes-viewer-1.0.0.tgz --tag latest
npm dist-tag ls structural-codes
npm dist-tag ls structural-codes-viewer
```

Per una release candidate usare il dist-tag `rc` per entrambi i package. Il tag
`beta` conserva il canale delle prerelease beta. Prima di annunciare la release,
verificare che npm mostri la stessa versione su entrambi i package nel canale
previsto.
