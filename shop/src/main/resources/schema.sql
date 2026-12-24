CREATE TABLE IF NOT EXISTS site_settings (
    name text PRIMARY KEY,
    value text NOT NULL
);
INSERT INTO site_settings VALUES ('site', 'shop') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS seller (
    username text PRIMARY KEY, password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
    id serial PRIMARY KEY, name text NOT NULL, category text NOT NULL, image text NOT NULL,
    price int NOT NULL CHECK (price > 0), description text NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS visits (
    event_id text PRIMARY KEY, visitor text NOT NULL, product int REFERENCES products,
    category text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), sent boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS visits_pending ON visits(created_at) WHERE NOT sent;
INSERT INTO products (name,category,image,price,description)
SELECT * FROM (VALUES
    ('静界 H7 降噪耳机','音频','/images/headphones.jpg',89900,'柔软包耳设计，坐进地铁也能听清轻声的前奏。'),
    ('拾光 One 即影相机','影像','/images/film.jpg',62900,'按下快门，把此刻的光线留在掌心。'),
    ('远行 24L 轻量背包','户外','/images/pack.jpg',36900,'为一日徒步准备的轻量收纳，透气背板贴合肩背。'),
    ('晨屿 中烘焙咖啡豆','咖啡','/images/beans.jpg',9800,'坚果与焦糖的香气，适合清晨的第一杯手冲。'),
    ('森野 双人帐篷','户外','/images/tent.jpg',129900,'在清晨的松林醒来。双层防风结构，收纳轻巧。'),
    ('黑曜 微单相机套装','影像','/images/camera.jpg',469900,'轻便机身与定焦镜头，从街角到山顶记录旅途。'),
    ('声场 Go 便携音箱','音频','/images/speaker.jpg',49900,'低频饱满，轻巧便携，周末野餐也有好音乐。'),
    ('雾白 陶瓷手冲套装','咖啡','/images/cafe.jpg',23900,'锥形滤杯搭配玻璃分享壶，稳定萃取，细品花果香。')
) AS seed WHERE NOT EXISTS (SELECT 1 FROM products);
