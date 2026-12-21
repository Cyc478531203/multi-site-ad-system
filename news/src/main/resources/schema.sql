CREATE TABLE IF NOT EXISTS site_settings (
    name text PRIMARY KEY,
    value text NOT NULL
);
INSERT INTO site_settings VALUES ('site', 'news') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS posts (
    id serial PRIMARY KEY, section text NOT NULL, title text NOT NULL, photo text NOT NULL,
    body text NOT NULL, author text NOT NULL
);
INSERT INTO posts(section,title,photo,body,author)
SELECT * FROM (VALUES
    ('城市','沿江慢行道连通，骑行和散步有了新路线','city','穿过桥下空间，原本被分割的步道连成一线。清晨，第一批骑行者沿着河岸出发。沿途增设的休憩平台、饮水点和树荫，也让短途散步成了居民日常的一部分。','城市观察组'),
    ('自然','山谷里的清晨，云雾如何改变森林的模样','road','太阳升起后，林间的薄雾缓缓散开。水汽附着在叶片上，沿着枝条滴入泥土。沿河徒步时，观察苔藓和水面上的倒影，能看见另一种森林的节奏。','林川'),
    ('生活','从一杯手冲开始，街角咖啡店的新日常','coffee','街角的长桌让陌生人坐在了一起。店主把当天烘焙的咖啡豆分装好，也给第一次尝试手冲的客人留出体验的位置。','何远'),
    ('文化','小型现场回归，独立音乐人走进社区','record','一把吉他和几排木椅就能布置一个舞台。周末的社区演出邀请附近的音乐人分享创作经历，听众也能在曲目之间与他们交谈。','文化编辑部'),
    ('自然','沿着海岸，记录潮水留在沙滩上的纹理','coast','潮水退去，细沙表面出现一层层平行的纹路。摄影爱好者在低角度的光线中记录这些短暂的图案。','季海')
) AS seed WHERE NOT EXISTS (SELECT 1 FROM posts);
CREATE TABLE IF NOT EXISTS slots (name text PRIMARY KEY, enabled boolean NOT NULL DEFAULT true);
INSERT INTO slots(name) VALUES ('sidebar') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS placements (
    token text PRIMARY KEY, visitor text NOT NULL, slot text NOT NULL REFERENCES slots,
    campaign int NOT NULL, impression boolean NOT NULL DEFAULT false, click boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS likes (visitor text NOT NULL, post int REFERENCES posts, PRIMARY KEY(visitor,post));
