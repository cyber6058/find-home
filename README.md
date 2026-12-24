# 每天替你看收容所

收容所沒放照片，也能依建檔日期、性別、毛色與備註整理詢問單。同區的候選排在前面，同一支電話的編號可以一次核對。

- 從 `index.html` 開啟本機靜態網站。這個目錄內附兩份固定名單，沒有背景連線或推播。
- `latest.json` 為 2026/12/24 的存檔，收錄最近 60 天建檔的貓狗。`real.json` 為 2026/8/16 存檔，保留 7/1 起的紀錄，回放時停用撥號。
- `search.js` 處理搜尋、計畫、複製與進度。個人查詢條件不傳送，僅在目前瀏覽器記住各組編號的詢問狀態。清除儲存空間會重置進度。
- `app.js` 與 `demo.json` 提供同一組示範照的實測回放。自行比對兩張照片再由 `worker.js` 與 `engine.js` 載入模型，優先使用 WebGPU，無法使用時改用 CPU。
- 貓照測試庫和收容名單分開。收容所照片由使用者點開官方連結查看，狗可查名單。目前沒有對外推播或自動聯絡。

## 來源與授權

| 內容 | 來源 | 授權 |
|---|---|---|
| 貓照片 | Tzu-Yuan Lin，[Cat Individual Images](https://www.kaggle.com/datasets/timost1234/cat-individuals)，已裁切縮小 | CC BY 4.0 |
| 貓狗判斷的狗照片（未收錄照片） | [MPDD](https://data.mendeley.com/datasets/v5j6m8dzhv/1) | CC BY 4.0 |
| 模型 | Meta [DINOv2-small](https://huggingface.co/facebook/dinov2-small)，已轉成 8 位元 | Apache 2.0 |
| 收容名單 | 農業部[動物認領養](https://data.gov.tw/dataset/85903) | 政府資料開放授權條款第 1 版 |

長得像不代表是同一隻，請由收容所核對晶片和特徵。
