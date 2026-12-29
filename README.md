# 走讀頭份 · 像素風 3D 街區

苗栗縣頭份市區（約 3.5 × 4.2 km）的可走 3D 網站：像素看板角色、斜俯視鏡頭、移軸景深，
可以和商家 NPC 對話、看商家資訊、購買示意商品，進入前先設定自己的 avatar。

製作流程借用 [hd2d-world-builder](https://github.com/Return7-T/hd2d-world-builder) 的概念
（資料 → 平面圖 → 可走場景 → 通行檢查），但沒有安裝或執行該 skill。

## 開啟

直接用瀏覽器打開 `site/index.html`，或 `cd site && python3 -m http.server 8791`。不需要建置、不需要連網。

操作：WASD／方向鍵移動、Shift 跑步、拖曳旋轉、滾輪縮放、R 鏡頭回正、E 對話、M 地圖、B 背包、T 時間模式、F 景深開關。

## 重新產生地圖

```sh
node tools/build-world.mjs   # data/raw/*.json → data/world.json、site/world.js、data/plan.svg
node tools/check-world.mjs   # 檢查每個站位與 NPC 都能從出生點走到（約 40 秒）
```

原始資料（2026-12-27 抓取，範圍 24.674–24.712°N、120.889–120.924°E，是頭份的連續市區；西緣與北緣含一小部分竹南鎮）：

- `data/raw/osm.json`：Overpass API，道路（含橋樑、隧道、斑馬線標記）、水系、公園與部分商家。
- `data/raw/osm-extras.json`：Overpass API，公車站、紅綠燈、消防栓、公共藝術等街道設施。
- `data/raw/overture-*.json`：Overture Maps 2026-12-16.0 的建物輪廓、商家點位、門牌、地表覆蓋。要重抓需要 DuckDB：
  `python3 -m venv .venv && .venv/bin/pip install duckdb && .venv/bin/python tools/fetch-overture.py`

## 市容參考

店面、招牌與街景的畫法參考了 Wikimedia Commons 上這個範圍內有座標的照片（上公園圓環一帶的街景 4 張，原出處 Panoramio）。
照片只用來歸納特徵（磁磚外牆的顏色、橫招牌加直式招牌、路邊成排機車、道路標線、圓環的噴水池與鐘塔），
沒有放進網站，所有畫面都是程式畫出來的像素圖。連鎖品牌只取大家認得的配色，不畫商標。

## 時間與光影

右上角的時鐘按鈕可以切換三種模式（也可按 T）：跟著現在的臺灣時間、時間流動（一天約 10 分鐘）、固定在某個時刻。
太陽由東向西移動，影子方向與長度、天色、窗燈、招牌與路燈都會跟著變。

## 哪些是真的、哪些是補的

| 內容 | 來源 |
| --- | --- |
| 道路、路名、水系、公園、學校等區域、斑馬線位置 | OpenStreetMap |
| 公車站（含站名）、紅綠燈、消防栓、公共藝術 | OpenStreetMap，位置會貼到最近的路緣 |
| 國道高架段與地下道 | OpenStreetMap 的橋樑／隧道標記；其餘路段畫成擋路的路堤，高度是假設 |
| 建物輪廓（約 6,600 棟） | Overture Maps：少數是 OSM 人工輪廓，多數是機器辨識，連棟街屋常被併成一塊 |
| 商家與機關的名稱、位置、地址、電話 | Overture Maps（信心度 ≥ 0.5）；OSM 有的店家再併入營業時間 |
| 門牌（約 37,400 筆） | Overture Maps；用來把商家定位到門口，也顯示在左上角 |
| 沿街空缺處約 6,700 棟街屋、樹木、路燈、機車、停車場汽車 | 程序化補全 |
| 樓高、外牆樣式、屋頂水塔與鐵皮加蓋、車道線 | 推估與裝飾 |
| 各店的門面樣式、招牌配色、店員制服 | 依行業與品牌推定，不是實際店面外觀 |
| 上公園圓環的噴水池與鐘塔 | 依實景照片擺設，尺寸與位置是概略 |
| 商品、價格、店員台詞 | 全部虛構示意，見 `tools/catalog.mjs` |
| 購買 | 只扣遊戲內的示意錢包並存在瀏覽器 localStorage，沒有金流 |

店員站在最近道路的人行道上，不一定在店門口正前方。

地圖資料 © OpenStreetMap 貢獻者（ODbL）、Overture Maps Foundation（建物 ODbL、商家 CDLA Permissive 2.0）。
three.js r170 依 MIT 授權（`site/vendor/THREE-LICENSE.txt`）。

## 大範圍的處理方式

- 產生器用網格空間索引（`tools/geo.mjs` 的 `Grid`），整個市區約 1 秒產生完。要換範圍，改 `tools/build-world.mjs` 與 `tools/fetch-overture.py` 的經緯度後重抓資料即可。
- 網站把建物、道路、車輛依 320 m 方格分塊，視野外與 900 m 以外不畫；店員在 260 m 內、店面與招牌在 130 m 內才建立，走遠就釋放。
- 地圖面板的清單一次最多列 120 筆，其餘用搜尋（店名、行業、路名）找。

## 街景觀察（試驗中）

用 Mapillary 的街景照片補上程序化猜不到的東西：招牌配色、招牌是直式或橫式、樓層數、外牆顏色。只記錄觀察到的屬性，不使用照片本身。

| 步驟 | 指令 | 產出 |
| --- | --- | --- |
| 寫入 token | `bash tools/set-token.sh --check` | `.env`（不進版控） |
| 抓照片中繼資料 | `node tools/fetch-mapillary.mjs` | `data/raw/mapillary-images.json` |
| 覆蓋統計 | `node tools/mapillary-stats.mjs` | 終端機摘要、`data/mapillary-coverage.json` |
| 下載一段街道的縮圖 | `node tools/pilot-photos.mjs [x] [z] [半徑] [張數]` | `data/raw/mapillary-photos/`、`data/pilot/context.json` |
| 記錄觀察 | 人或模型看圖後填寫 | `data/streetscape/*.json` |
| 套用 | `node tools/build-world.mjs` | 商家多一個 `seen` 欄位，建物樓層與顏色被覆蓋 |

`data/streetscape/*.json` 以店名對應商家（限定在 `center`、`radius` 範圍內），建物則是該商家背後那一棟。目前只有中正路一段（26 家商家、16 棟建物）。

照片來源為 Mapillary 貢獻者，授權 CC BY-SA 4.0；`data/raw/mapillary-photos/` 內的縮圖若要再散布需標示來源並沿用相同授權。

## 個別建模

每棟建物在產生時決定自己的造型參數，網站端依參數建立幾何，不再是所有建物共用同一套牆面。

| 欄位 | 內容 | 來源 |
| --- | --- | --- |
| `kind` | shop 透天、row 連棟街屋、apt 公寓、tower 大樓、office 辦公商業、factory 鐵皮廠房、school 學校、temple 廟宇、house 獨棟 | 名字 → Overture 類別 → 樓層 → 面積與是否臨路 |
| `fronts` | 面向道路的牆邊（第一個是主要門面） | 輪廓與道路的幾何關係 |
| `win` | 這棟樓的窗型（8 種） | 依造型挑選 |
| `style` | 外牆材質：0 磁磚、1 洗石子、2 二丁掛、3 粉刷、4 玻璃帷幕、5 鐵皮浪板 | 依造型挑選；有街景觀察時以觀察為準 |
| `top` | 高度 | 資料有樓層就用資料，其次街景觀察，最後才依造型估計 |

造型決定的幾何：一樓店面只開在臨路面並有雨遮、窗戶每 4 m 一個開間對齊牆面、側牆後牆為素牆、公寓與學校有逐層陽台或走廊、廠房與廟與獨棟（輪廓為四邊形時）是斜屋頂、大樓頂部有退縮的屋突、連棟街屋每一戶有自己的顏色與窗型。

沿街補的建物（`src: gen`）沒有真實資料，只會是 shop 或 row。

## 建物位置、地形與室內

**建物位置**：以官方門牌點為依據。衛星辨識的輪廓整體偏移約 3 m，已用「門牌落在輪廓內的數量最多」求出的位移校正；沒有被任何輪廓涵蓋的門牌，各補一棟朝向最近道路的街屋（`src: gen`）。舊的「沿街把空位填滿」已移除。

**地形**：`node tools/fetch-dem.mjs` 抓 AWS Terrain Tiles（約 30 m 解析度）存成 `data/raw/dem.json`，產生器平滑後寫進 `world.terrain`（20 m 網格，以出生點為 0）。網站端在頂點著色器裡把所有東西依所在位置抬升，物件座標本身維持平面，所以碰撞與擺放不受影響。

- 河道：沿水系把地面挖掉，水面低於地面 1.2–3.2 m，兩側是直立護岸。
- 人行道：主要道路與一般街道兩側是高 17 cm 的實體人行道，遇到別條路的路面會斷開；角色走上去會跟著墊高。

**室內**：走到建物門口（主要門面中央）按 E 進入，走回門口踏墊按 E 離開。室內依店家行業（商店貨架、餐飲桌椅、診所候診區…）或建物造型（住家、廠房、教室、廟、大廳）布置，店員站在櫃台後，可照常對話與購買。室內是程序化產生的示意空間，不是實際格局。

## 店員進店與攤販餐車

- `tools/build-world.mjs` 會替每位有所屬建物的店員在一樓牆面排一個店口（`npc.open`：邊索引、起訖位置、深度），店員站在店口裡面；同一面牆的店口不重疊，店口外必須有可走的空地。
- 網站端畫牆時把店口留空，補上地板、側牆、後牆（店面陳設）與櫃台；橫招牌立在雨遮前緣。對話要站在店口這一側，按 E 時對話優先於進入建物。
- 攤販（`streetfood` 類別，或店名像攤車的小吃）留在路邊，配一台餐車（`npc.cart = 1`）；所屬建物擺不下店口的商家在門外擺摺疊桌與陽傘（`npc.cart = 2`）。沒有所屬建物的商家（加油站、小祠等）仍站在戶外。
- 攤販是依類別與店名判斷的，不是實地確認；有些其實有店面。
- 主角被建物擋住時顯示深色剪影，建物不再挖透視洞。

## 資料來源與授權

- 道路、部分建物與商家：© OpenStreetMap 貢獻者，[ODbL 1.0](https://www.openstreetmap.org/copyright)。
- 建物輪廓：Overture Maps Foundation（含 OSM 來源，ODbL）；商家（places）：Overture Maps Foundation，CDLA Permissive 2.0。
- 地形：Mapzen Terrain Tiles（AWS Open Data），來源含 SRTM、JAXA AW3D30 等，見 https://github.com/tilezen/joerd/blob/master/docs/attribution.md 。
- 招牌配色的部分觀察來自 Mapillary 街景（CC BY-SA），本專案只記錄屬性，不含照片。
- `site/world.js` 與 `data/world.json` 是上述資料的衍生資料庫，依 ODbL 1.0 提供。
- 程式碼：Copyright © 2026 gwp4-studio，依 [GNU GPL v3.0](LICENSE) 授權。
- 資料檔的授權與出處全文見 [LICENSE-DATA.md](LICENSE-DATA.md)。
- `site/vendor/three.js` 為 three.js（MIT）。
- 手機號碼不放進公開資料；商品與價格為虛構示意。
- 店名、位置有錯，請開 [GitHub issue](https://github.com/gwp4-studio/3d-toufen/issues) 回報。

## 引導、找路與集章

- 第一次進入有三步引導；右上角 ❓ 可重看操作說明，並可關閉景深模糊。
- 地圖清單點選是「設定目的地」，畫面上方出現方向箭頭與距離；⚡ 或點地圖才是直接移動。搜尋框下方有行業快捷鈕。
- 走到 `spots` 的地點 28 m 內會蓋章，進度存在瀏覽器（`toufen.save` 的 `stamps`）。
- 店家面板可複製分享連結（`#shop=<商家編號>`，開啟後直接來到店門口）與開啟已填好內容的 GitHub issue 回報錯誤。
- 名牌只顯示 34 m 內、看得到店口的最近 6 家；主角被樓擋住時鏡頭會自動抬高。
- 時間預設跟著臺灣的現實時間；晚上進入時，引導第一步有按鈕可改成下午的光線。
- `index.html` 引用的樣式與程式檔帶有 `?v=` 版本參數，改檔後要一起更新，否則瀏覽器可能拿到新頁面配舊程式。
