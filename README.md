# 每天替你看收容所

貓狗走失後，每天比對新入所的動物。這是可以操作的網頁原型，照片只在瀏覽器裡計算，不會上傳。

- `engine.js`：自製的 DINOv2-small 瀏覽器運算程式，優先用 WebGPU，沒有就用處理器
- `worker.js`：找出貓的位置、比對長相、判斷是貓或狗
- `app.js`：畫面、走失期限、名單篩選
- `real.json`：農業部動物認領養開放資料，2026 年 8 月 16 日存檔，拾獲地點只保留到鄉鎮市區

## 來源與授權

| 內容 | 來源 | 授權 |
|---|---|---|
| 貓照片 | Tzu-Yuan Lin，[Cat Individual Images](https://www.kaggle.com/datasets/timost1234/cat-individuals)，已裁切縮小 | CC BY 4.0 |
| 貓狗判斷的狗照片（未收錄照片） | [MPDD](https://data.mendeley.com/datasets/v5j6m8dzhv/1) | CC BY 4.0 |
| 模型 | Meta [DINOv2-small](https://huggingface.co/facebook/dinov2-small)，已轉成 8 位元 | Apache 2.0 |
| 收容名單 | 農業部[動物認領養](https://data.gov.tw/dataset/85903) | 政府資料開放授權條款第 1 版 |

長得像不代表是同一隻，請由收容所核對晶片和特徵。
