# kubeconform schemas provenance

- Source: `yannh/kubernetes-json-schema`, directory `master-standalone-strict`
  (https://github.com/yannh/kubernetes-json-schema).
- Licence: Apache-2.0 (the upstream repository's LICENSE).
- Fetched 2026-12-17, one file per supported kind, kept verbatim.
- Naming follows kubeconform's `{{.ResourceKind}}{{.KindSuffix}}.json` template, so the adapter
  passes `-schema-location {pluginDir}/assets/schemas/{{.ResourceKind}}{{.KindSuffix}}.json`.
- Update procedure: re-fetch the same directory files, keep them verbatim, update VERSION, and re-run
  `src/core/plugin-assets.test.ts`.

- file: configmap-v1.json
- sha256: e2a23fd242fdb514c750d5bc1445f4e80b97b08352f892c856ee1d2a3be17e48
- file: cronjob-batch-v1.json
- sha256: e91df723c169d5ae16e169a8df5cd2ed87c69e14b5f9d9e2cc2eb29aa65a2597
- file: daemonset-apps-v1.json
- sha256: 4bdc4d75139d6e7d4cb20c47449f5a129ebcf248c334b683f780955086f9f791
- file: deployment-apps-v1.json
- sha256: 4ef24f68a9934a26d4172a07a066f59e2e7c269d46542538a38cca134d469df0
- file: horizontalpodautoscaler-autoscaling-v2.json
- sha256: ff29aa9bf546bb22eff2192824c5f02158b7aab2df2b00d4a1156e9ebb97d92a
- file: ingress-networking-v1.json
- sha256: ec6d9895f768ab9c36836ffe3cb060700d6f2658ee0caec6f3e8dadaef499259
- file: job-batch-v1.json
- sha256: 036a809bad9a64e56247a54cd575012f0c5f9dccce7b992899dfb4ce13bf11e9
- file: networkpolicy-networking-v1.json
- sha256: f6324cc464f62228b0418f438d167208e4f86c7e3677ba30f608e79a8b26ba79
- file: persistentvolumeclaim-v1.json
- sha256: b1a1553ea6fc196f31b962296aa2836a61ee89516fd2e5fcab20df84472dd7ad
- file: pod-v1.json
- sha256: 07d289767c9e5c2dd3fab03a7775d65cd3f30716b4b43339f32d35f8fde661b5
- file: role-rbac-v1.json
- sha256: 09e6af32ea82c8ed3ca322261d67de0a776ec79da15635a599e43e63afbec4af
- file: rolebinding-rbac-v1.json
- sha256: 005bd663d1ffdf7434209ea0808f9101a537f3d1bbba86c7dc97e062927b7fcf
- file: secret-v1.json
- sha256: 137c74a5192f6f024951eb987916b0d6fec5f0252ad368fa10f5e208fde9ab97
- file: service-v1.json
- sha256: c03f28fb6160b3802cb75cc38d65091f9dccebc5296bf1da28f71ba7ba7c2888
- file: serviceaccount-v1.json
- sha256: 769a132bf122ea425f19d9f65945f846ad58bb14ff6a521725503b033e127d1d
- file: statefulset-apps-v1.json
- sha256: 8210b8f22f85dbf75f09db64bf9dff0a2c4342f7dd08d672d094310513ffeb34
