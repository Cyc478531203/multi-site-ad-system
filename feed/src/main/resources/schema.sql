CREATE TABLE IF NOT EXISTS site_settings (
    name text PRIMARY KEY,
    value text NOT NULL
);
INSERT INTO site_settings VALUES ('site', 'feed') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS posts (
    id serial PRIMARY KEY, section text NOT NULL, title text NOT NULL, photo text NOT NULL,
    body text NOT NULL, author text NOT NULL
);
INSERT INTO posts(section,title,photo,body,author)
SELECT * FROM (VALUES
    ('旅行','在山顶等一次日出','ridge','四点出发，山脊先亮了起来。带了热咖啡和两卷胶片，在这里坐到云散。','山野阿泽'),
    ('日常','周末，把时间交给海边','coast','风不大，刚好能听到浪花在脚边碎开的声音。这是今天最喜欢的一帧。','一颗橘子'),
    ('摄影','星空下的漫长曝光','night','等了两小时，终于遇到没有云的几分钟。山顶的风比想象中冷，幸好带了厚外套。','方也'),
    ('日常','留一首歌给周日午后','record','把窗帘拉开，让光落在吉他上。练了很久的那一段，今天终于顺了。','麦子'),
    ('旅行','和朋友围坐一晚','camp','搭好帐篷，天色刚好暗下来。没有信号，围坐在一起聊到很晚。','北方小岛')
) AS seed WHERE NOT EXISTS (SELECT 1 FROM posts);
CREATE TABLE IF NOT EXISTS slots (name text PRIMARY KEY, enabled boolean NOT NULL DEFAULT true);
INSERT INTO slots(name) VALUES ('timeline') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS placements (
    token text PRIMARY KEY, visitor text NOT NULL, slot text NOT NULL REFERENCES slots,
    campaign int NOT NULL, impression boolean NOT NULL DEFAULT false, click boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS likes (visitor text NOT NULL, post int REFERENCES posts, PRIMARY KEY(visitor,post));
