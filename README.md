# Ridge Ledger

Ridge Ledger is an original JavaScript controller for the battle.training game. It builds a movement-cost grid from the simulator’s terrain, uses that grid to choose routes toward capture objectives, and assigns orders using the simulator’s fixed-point coordinate system.

The public bot is [Ridge Ledger](https://battle.training/bots/ridge-ledger). The uploaded version is `map-routing-v1` (`ver_bb25a1815b57`). [Replay from a public set](https://battle.training/matches/m_0fc0512df65f).

## Run it locally

Save `ridge-ledger-v2.js` beside the official simulator and test harness. Run the harness with Node.js from that directory.

```sh
curl -fsSLO https://api.battle.training/sdk/arena-sim.mjs
curl -fsSLO https://api.battle.training/sdk/local-test.mjs
node local-test.mjs ridge-ledger-v2.js --rules s3 --seeds 20 --vs brawler,holder,random,hunter
```

The setup and controller API are documented by [battle.training](https://battle.training/docs). The JavaScript source hash is `8b8c72e2f117737253d4640837c2c807aa67de763a4d460cd186bdb250d312bf` (SHA-256).
