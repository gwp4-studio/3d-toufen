# 資料授權

本專案的程式碼依 GNU GPL v3.0 授權（見 `LICENSE`）。下列**資料檔**不適用 GPL，另依本檔說明授權。

## 適用範圍

- `site/world.js`
- `data/world.json`
- `data/plan.svg`
- `data/mapillary-coverage.json`
- `data/streetscape/*.json`

## 授權

`site/world.js` 與 `data/world.json` 是由 OpenStreetMap 資料衍生的資料庫，依
[Open Data Commons Open Database License (ODbL) v1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。
你可以複製、散布、改作這份資料庫，條件是：

1. **標示出處**：標明資料來自 OpenStreetMap 貢獻者及下列其他來源。
2. **相同方式分享**：公開散布改作後的資料庫時，須同樣以 ODbL 提供。
3. **保持開放**：不得以技術手段限制他人取用。

其餘資料檔（`plan.svg`、`mapillary-coverage.json`、`streetscape/*.json`）為本專案自行整理的衍生內容，一併以 ODbL v1.0 提供。

## 出處

| 內容 | 來源 | 授權 |
| --- | --- | --- |
| 道路、部分建物與商家 | © [OpenStreetMap 貢獻者](https://www.openstreetmap.org/copyright) | ODbL 1.0 |
| 建物輪廓 | Overture Maps Foundation（含 OpenStreetMap 來源） | ODbL 1.0 |
| 商家（places）、門牌 | Overture Maps Foundation | CDLA Permissive 2.0 等，詳見 [Overture 出處說明](https://docs.overturemaps.org/attribution/) |
| 地形 | Mapzen Terrain Tiles（AWS Open Data） | 各來源條款見 [attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| 招牌配色、建物外觀的觀察紀錄 | 觀察自 Mapillary 街景 | 照片為 CC BY-SA 4.0；本專案只記錄屬性，不含照片 |

## 不在開放資料之內

- 商品與價格是程式產生的虛構示意，不代表任何店家的實際販售內容。
- 樓高多為推估；約一半建物（`src` 為 `gen`）是依門牌位置程序化補上的，並非實測輪廓。
- 商家名稱、位置可能過時或有誤，並非與店家合作。發現錯誤請開
  [GitHub issue](https://github.com/gwp4-studio/3d-toufen/issues)。

## 第三方程式

- `site/vendor/three.js`：three.js，MIT 授權，授權全文見 `site/vendor/THREE-LICENSE.txt`。
