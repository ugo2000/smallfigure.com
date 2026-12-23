/* smallfigure · 中英文切换（须在 app.js 之前加载） */
(function () {
  'use strict';

  var LANGS = ['zh', 'en'];
  var STORE_KEY = 'sf_lang';

  /* ---------- 字典 ---------- */
  var DICT = {
    zh: {
      'site.title': 'smallfigure · 原创小人素材图鉴｜透明 PNG 素材免费下载',
      'meta.desc': 'smallfigure 原创小人素材图鉴：透明 PNG 立绘、武器装备、徽章、动物、异星生物等原创素材，每件都有自己的故事由来。支持分类与尺寸筛选，注册后免费下载大图。',
      'hero.subtitle': '万物皆有自己的故事，smallfigure 收集这些故事',
      'hero.kicker': '原创素材图鉴',
      'hero.title': '万物皆有自己的故事',
      'hero.sub': 'smallfigure 收集这些故事：475 件原创小人、小徽章和奇异物件，按分类浏览，大图免费下载',
      'hero.pill.count': '475 件素材',
      'hero.pill.cats': '74 个分类',
      'hero.pill.free': '大图免费下载',
      'hero.cta': '开始浏览',
      'hero.bg.alt': '老张、果克星人和站内原创小人们漂浮在夜空中的宣传画',
      'search.placeholder': '搜素材 / 标签：角色、武器、弹药、动物、食物、载具、异星生物、异星植物、石器、液体、法典、法器、城堡、家具、科技、猎食、星球、透明、徽章、动图、乐器、稻草人、尖牙、石头、货币、符号、飞船、空间武器、飞行靴、盾牌、能量块、变形兽、望远镜、刺绣、瓷器、编绳、木刻、玻璃、骑兽、武士、道士、萨满、枪械、喇叭铳、灯笼铳、外卖、咖啡师、健身、白领、滑板、司机、仙童、奇食瓶罐、长毛皮鞋、古怪虫豸、怪诞星座、无厘头、复古、古今混搭、异形兵刃、怪异巨人、怪异骷髅、怪兽玩具、古怪走兽、深海怪鱼、怪鸟、钥匙、挂锁、门环、扳手、铰链、立体公仔、宇航员、机器人、小恐龙、蛋糕娃、童话人物、红斗篷、锡兵、长靴猫、拇指姑娘、雪之女王、提灯木偶、盛装外星人、维多利亚、和服、礼服裙、军礼服、旗袍、帝王袍、怪奇化学仪、蒸馏瓶、冷凝管、滴定管、烧瓶、漏斗、量筒、箍桶匠、修表匠、皮匠、磨刀匠、戏曲、武生、花旦、花脸、老生、丑角、青衣、水袖、海洋怪兽、海龙、克拉肯、巨蟹、水母、海象、灯笼鱼、衣装植物、蘑菇先生、礼帽、仙人掌、围巾、荷花、和服、向日葵、背带裤、藤蔓、雨靴、郁金香、古董金属人、黄铜小矮人、发条、齿轮、青铜骑士、锡皮鼓手、铜锈、书吏、镀金、园丁、洒水壶、小器械、自鸣铜座钟、多节铜机械手、喷汽小风轮、自动研墨磨、折叠观星仪、发条八音匣、中国玩具、空竹、陀螺、毽子、风筝、走马灯、九连环、布老虎、童戏小人、抖空竹、踢毽子、放风筝、捧走马灯、摇拨浪鼓、抽陀螺、奇想徽章、云中鲸、瓶中雷、蜂巢钟、眼钥匙、发条行星、蛾与烛、锁孔花园、月蜗、伞水母、茶杯星河、火柴盒篝火、书页飞鸟、灯中小鱼、齿轮树、钥匙月、瓶中帆、井中星夜、抽屉春天、镜中彗星、笼中云、沙漏花、门里海、羽笔月、齿轮蝶、信封森林、灯泡雨、棋子城堡、贝壳唱片、异星叶片、星脉叶、晶格叶、齿轮叶、月相叶、灯脉叶、双螺叶、鳞甲叶、露镜叶、对称纹样、开屏孔雀纹、展翅蝶纹、盛莲纹、正面鸮纹、插花瓶纹、星月曼陀罗纹、双鱼纹、圣甲虫纹…',
      'toolbar.cats': '分类筛选',
      'filter.size': '尺寸',
      'size.all': '全部尺寸',
      'size.s': '≤ 400 px',
      'size.m': '401 – 800 px',
      'size.l': '801 – 1600 px',
      'size.xl': '> 1600 px',
      'filter.sort': '排序',
      'sort.newest': '最新优先',
      'sort.default': '原始顺序',
      'sort.size-desc': '尺寸从大到小',
      'sort.bytes-desc': '体积从大到小',
      'sort.name': '名称',
      'chips.all': '全部',
      'chips.more': '更多',
      'chips.less': '收起',
      'card.detail': '详情页',
      'count.line': '共 <b>{total}</b> 张素材，当前显示 <b>{n}</b> 张',
      'count.searching': '（搜索：“{q}”）',
      'count.page': ' · 第 {p} / {t} 页',
      'pager.prev': '‹ 上一页',
      'pager.next': '下一页 ›',
      'empty.title': '没有匹配的图片',
      'empty.reset': '清空筛选条件',
      'footer.coop.title': '合作与支持',
      'footer.coop.site': '网站合作',
      'footer.coop.invest': '投资',
      'footer.coop.ads': '广告接入',
      'footer.coop.donate': '捐赠',
      'footer.coop.desc': '以上任意一项，邮件直接聊：',
      'footer.ai': '关于虚构与授权的说明：各处「故事由来」均为虚构设定，非事实陈述，素材规格以灯箱参数区为准；本站不承诺商用授权，转载或使用请保留署名与出处（smallfigure.com）。相关声明统一在此披露，不逐图重复。',
      'auth.login': '登录',
      'auth.logout': '退出',
      'auth.title': '登录后下载',
      'auth.tab.login': '登录',
      'auth.tab.register': '注册',
      'auth.email': '邮箱',
      'auth.password': '密码',
      'auth.submit.login': '登录',
      'auth.submit.register': '注册',
      'auth.hint': '下载需要注册登录；密码至少 8 位，仅用于本站账号。',
      'lb.download.login': '登录后下载',
      'auth.err.bad-email': '邮箱格式不太对',
      'auth.err.bad-password': '密码至少 8 位',
      'auth.err.bad-json': '请求没发对，刷新页面试试',
      'auth.err.email-taken': '这个邮箱已经注册过了，直接登录吧',
      'auth.err.wrong-credentials': '邮箱或密码不对',
      'auth.err.rate-limited': '操作太频繁了，歇一会再试',
      'auth.err.no-db': '服务暂时不可用，稍后再试',
      'auth.err.no-session': '登录已过期，请重新登录',
      'auth.err.server-error': '服务器打了个盹，稍后再试',
      'auth.err.network': '网络不稳，检查一下连接',
      'footer.contact': '联系：',
      'footer.hosted': '© 2026 smallfigure.com',
      'lb.close': '关闭',
      'lb.download': '下载大图',
      'lb.story': '故事由来',
      'cat.intro': '分类解说',
      'lb.prev': '‹ 上一张',
      'lb.next': '下一张 ›',
      'bgm.title': '背景音乐',
      'bgm.aria': '背景音乐开关',
      'bgm.on': '背景音乐播放中，点击关闭',
      'bgm.off': '背景音乐已关闭，点击开启',
      'bgm.waiting': '浏览器拦了自动播放，点一下即响',
      'toTop.title': '回到顶部',
      'toTop.aria': '回到页面顶部',
      'toTop.label': '回到顶部',
      'badge.anim': '动画',
      'badge.transparent': '透明 PNG',
      'dl.badge': '已被下载 {n} 次',
      'meta.srcSize': '原始尺寸',
      'meta.siteSize': '站内尺寸',
      'meta.bytes': '文件体积',
      'meta.type': '类型',
      'meta.downloads': '下载次数',
      'meta.times': '次',
      'type.sheet': '逐帧动画精灵图 × {n} 帧',
      'type.anim': 'WebP 循环动图',
      'type.still': 'PNG 静图',
      'cat.transparent': ' · 透明 PNG',
      'error.load': '素材数据加载失败：{msg}',
      'lang.label': '语言',
      'hero.arena.cta': '⚔ 武林争锋 · 联网对战',
      'arena.title': '武林争锋 · 原创角色联网格斗 | smallfigure',
      'arena.meta.desc': '武林争锋：用 smallfigure 原创立绘做的 2D 格斗游戏。6 位角色、6 座主场、11 种招式，支持联网对战、人机练习和本地双人。免费试玩，可下载离线版。',
      'arena.og.title': '武林争锋 · 原创角色联网格斗',
      'arena.og.desc': '6 位原创角色、6 座主场、11 种招式。联网对战、人机练习、本地双人。',
      'arena.brand': '/ 武林争锋',
      'arena.back': '← 返回素材图鉴',
      'arena.h1': '武林争锋',
      'arena.desc': '用本站原创人物立绘做的 2D 格斗游戏。六位身怀绝技的武者，六座各有配乐的主场，搓招、组合键、超必杀一应俱全。免费玩联网版，也可以下载离线单机版。',
      'arena.cta.net': '⚔ 联网对战（真人匹配）',
      'arena.cta.solo': '🎮 单机 / 本地双人',
      'arena.cta.itch': '⬇ itch.io 下载 / 支持',
      'arena.shot.alt1': '武林争锋实机画面：重拳命中',
      'arena.shot.alt2': '轻脚踢击',
      'arena.shot.alt3': '超必杀特写',
      'arena.s1.title': '这是一款认真做的格斗游戏',
      'arena.s1.lead': '不是换皮小游戏。帧图、判定盒、取消窗口、受身硬直、连段计数都按格斗游戏的方式做。',
      'arena.c1.b': '六位原创角色',
      'arena.c1.s': '龙影、铁砂、白鹤、醉仙、蝎尾、石僧。全部来自本站原创立绘，各有招式、声线和主场。',
      'arena.c2.b': '六座主场',
      'arena.c2.s': '晨钟寺、兵器坊、雪岭、酒肆、大漠、夜战。场景、地砖、天空和背景音乐随角色与回合切换。',
      'arena.c3.b': '十一招体系',
      'arena.c3.s': '波动、升龙、旋风腿、超必杀，加上光波刃、倒立风车、旋身升龙、影袭、风火轮等原创组合技。',
      'arena.c4.b': '三种玩法',
      'arena.c4.s': '联网匹配真人、人机练习、同键盘本地双人。排队绝不偷偷转 AI，人机只能自己选。',
      'arena.c5.b': '手绘级动作',
      'arena.c5.s': '整张立绘做骨骼蒙皮，手臂刚性分件，逐帧烘焙。拳锋和脚尖光效贴着真实肢体走，不打空气。',
      'arena.c6.b': '原创音效配乐',
      'arena.c6.s': '打击音三层合成，六首场景配乐、六套角色声线，全部程序生成，无外部素材。',
      'arena.s2.title': '实机画面',
      'arena.s2.lead': '直接从游戏画布抓帧，没有美化。',
      'arena.s3.title': '基本操作',
      'arena.s3.lead': '方向是相对朝向的：6 永远表示朝对手走，面朝左也一样成立。',
      'arena.k1': '后退 / 前进',
      'arena.k2': '跳 / 蹲',
      'arena.k3': '轻拳 / 重拳',
      'arena.k4': '轻脚 / 重脚',
      'arena.k5': '波动拳',
      'arena.k6': '升龙',
      'arena.k7': '闪身（无敌）',
      'arena.k8': '崩防撞',
      'arena.k9': '光波刃',
      'arena.k10': '倒立风车',
      'arena.k11': '影袭',
      'arena.k12': '风火轮',
      'arena.itch.movelist': '在 itch.io 查看完整出招表 →',
      'arena.footer': '角色立绘来自 <a href="/" style="color:var(--gold)">smallfigure.com</a> · 游戏代码、动作、音效与配乐由作者原创 · 支持开发者请到 itch.io 下载付费版'
    },
    en: {
      'site.title': 'smallfigure · Original Figure Asset Gallery | Transparent PNG Assets',
      'meta.desc': 'smallfigure is an original figure asset gallery: transparent PNGs of character art, weapons, badges, creatures and more — each with its own backstory. Filter by category and size; free full-size downloads after sign-up.',
      'hero.subtitle': 'Everything has its own story — smallfigure collects them',
      'hero.kicker': 'Original Asset Gallery',
      'hero.title': 'Every little figure has a story',
      'hero.sub': 'smallfigure collects them all — 475 original figures, badges and oddities. Browse by category, download full images for free.',
      'hero.pill.count': '475 assets',
      'hero.pill.cats': '74 categories',
      'hero.pill.free': 'Free full-size downloads',
      'hero.cta': 'Start browsing',
      'hero.bg.alt': 'Laozhang, the Guck aliens and other original smallfigures floating in a starry night',
      'search.placeholder': 'Search art / tags: character, weapon, ammo, animal, food, vehicle, alien, flora, stone age, potion, grimoire, wand, castle, furniture, device, predation, planet, transparent, badge, animation, instrument, scarecrow, fangs, stone, currency, symbol, spaceship, space weapon, flying boot, shield, energy block, morph monster, telescope, embroidery, porcelain, macrame, woodblock, stained glass, rider, warrior, taoist, shaman, firearm, blunderbuss, courier, barista, fitness, commuter, skater, driver, odd elder, imp, flying beast, odd plant, jewel, fairy kid, odd food jar, furry boot, weird bug, odd constellation, nonsense, retro, fusion, odd blades, bizarre giants, bizarre skulls, odd weapons, monster toys, odd beasts, odd fish, odd birds, keys, locks, padlock, knocker, wrench, hinge, toy figures, astronaut, robot, dino, cake figure, fairytale, red cloak, tin soldier, booted cat, thumbelina, snow queen, lantern puppet, dressed aliens, victorian, kimono, ball gown, military, qipao, royal robe, odd chemistry, distillation flask, condenser, burette, flask, funnel, cylinder, cooper, clockmaker, leatherworker, grinder, opera, warrior, maiden, painted face, scholar, clown, qingyi, water sleeves, sea monster, serpent, kraken, crab, jellyfish, walrus, anglerfish, costumed plant, mushroom gentleman, top hat, cactus, scarf, lotus, kimono, sunflower, overalls, ivy, rain boots, tulip, antique metal folk, brass gnome, clockwork, gears, bronze knight, tin drummer, verdigris, scribe, gilded, gardener, watering can, tiny contraptions, chiming brass clock, jointed brass grabber, steam-puff whirligig, self-grinding ink mill, folding astrolabe, clockwork music box, chinese toys, diabolo, top, jianzi, kite, lantern, tangram, cloth tiger, children at play, kite flyer, lantern bearer, pellet drum, whipping top, curious emblems, cloud whale, bottled lightning, honeycomb clock, eye key, clockwork planet, moth and candle, keyhole garden, moon snail, umbrella jellyfish, teacup galaxy, matchbox campfire, page birds, lantern fish, gear tree, key moon, bottled sail, well of stars, drawer spring, telescope comet, caged cloud, hourglass bloom, door to the sea, quill moon, gear butterfly, envelope forest, rain bulb, chess castle, shell record, alien leaves, star vein, crystal honeycomb, clockwork leaf, moonphase, lantern vein, twin spiral, metal scales, dew lens, symmetric motifs, peacock fan, open-wing butterfly, blooming lotus, front-facing owl, flower vase, celestial mandala, twin fish, scarab beetle…',
      'toolbar.cats': 'Category filter',
      'filter.size': 'Size',
      'size.all': 'All sizes',
      'size.s': '≤ 400 px',
      'size.m': '401 – 800 px',
      'size.l': '801 – 1600 px',
      'size.xl': '> 1600 px',
      'filter.sort': 'Sort',
      'sort.newest': 'Newest first',
      'sort.default': 'Original order',
      'sort.size-desc': 'Size, largest first',
      'sort.bytes-desc': 'File size, largest first',
      'sort.name': 'Name',
      'chips.all': 'All',
      'chips.more': 'More',
      'chips.less': 'Less',
      'card.detail': 'Details',
      'count.line': '{total} figures in total, showing <b>{n}</b>',
      'count.searching': ' (search: "{q}")',
      'count.page': ' · page {p} / {t}',
      'pager.prev': '‹ Prev',
      'pager.next': 'Next ›',
      'empty.title': 'No matching images',
      'empty.reset': 'Reset filters',
      'footer.coop.title': 'Partnership & Support',
      'footer.coop.site': 'Site partnerships',
      'footer.coop.invest': 'Investment',
      'footer.coop.ads': 'Advertising',
      'footer.coop.donate': 'Donations',
      'footer.coop.desc': 'For any of the above, just send an email: ',
      'footer.ai': 'About fiction and licensing: every "Backstory" is fictional lore, not a statement of fact, and specs are as shown in each lightbox. We make no commercial-licensing commitment; if you repost or use the assets, please retain attribution and source (smallfigure.com). These disclosures are unified here rather than repeated on every image.',
      'auth.login': 'Log in',
      'auth.logout': 'Log out',
      'auth.title': 'Log in to download',
      'auth.tab.login': 'Log in',
      'auth.tab.register': 'Sign up',
      'auth.email': 'Email',
      'auth.password': 'Password',
      'auth.submit.login': 'Log in',
      'auth.submit.register': 'Sign up',
      'auth.hint': 'Downloads require an account. Password: at least 8 characters, used only for this site.',
      'lb.download.login': 'Log in to download',
      'auth.err.bad-email': 'That email doesn\u2019t look right',
      'auth.err.bad-password': 'Password needs at least 8 characters',
      'auth.err.bad-json': 'Malformed request, try refreshing the page',
      'auth.err.email-taken': 'That email is already registered \u2014 try logging in',
      'auth.err.wrong-credentials': 'Wrong email or password',
      'auth.err.rate-limited': 'Too many attempts, try again in a bit',
      'auth.err.no-db': 'Service temporarily unavailable',
      'auth.err.no-session': 'Session expired, please log in again',
      'auth.err.server-error': 'Server hiccup, try again later',
      'auth.err.network': 'Network issue, check your connection',
      'footer.contact': 'Contact: ',
      'footer.hosted': '© 2026 smallfigure.com',
      'lb.close': 'Close',
      'lb.download': 'Download full image',
      'lb.story': 'Backstory',
      'cat.intro': 'About this category',
      'lb.prev': '‹ Previous',
      'lb.next': 'Next ›',
      'bgm.title': 'Background music',
      'bgm.aria': 'Background music toggle',
      'bgm.on': 'Music playing, click to turn off',
      'bgm.off': 'Music off, click to turn on',
      'bgm.waiting': 'Autoplay blocked by browser, click to play',
      'toTop.title': 'Back to top',
      'toTop.aria': 'Back to top of page',
      'toTop.label': 'Back to top',
      'badge.anim': 'Animated',
      'badge.transparent': 'Transparent PNG',
      'dl.badge': 'Downloaded {n} times',
      'meta.srcSize': 'Original size',
      'meta.siteSize': 'Size on site',
      'meta.bytes': 'File size',
      'meta.type': 'Type',
      'meta.downloads': 'Downloads',
      'meta.times': '',
      'type.sheet': 'Frame-by-frame sprite sheet × {n} frames',
      'type.anim': 'WebP loop animation',
      'type.still': 'PNG still image',
      'cat.transparent': ' · Transparent PNG',
      'error.load': 'Failed to load gallery data: {msg}',
      'lang.label': 'Language',
      'hero.arena.cta': '⚔ Wulin Arena · Play Online',
      'arena.title': 'Wulin Arena · Original Online Fighter | smallfigure',
      'arena.meta.desc': 'Wulin Arena is a 2D fighter built from smallfigure original character art: 6 fighters, 6 stages, 11 moves, online matchmaking, AI practice and local 2-player. Play free or grab the offline build.',
      'arena.og.title': 'Wulin Arena · Original Online Fighter',
      'arena.og.desc': '6 original fighters, 6 stages, 11 moves. Online matches, AI practice, local 2-player.',
      'arena.brand': '/ WULIN ARENA',
      'arena.back': '← Back to the gallery',
      'arena.h1': 'WULIN ARENA',
      'arena.desc': 'A 2D fighter made from the original character art on this site. Six martial artists, six stages with their own music, plus motion inputs, button combos and supers. Play online for free, or download the offline solo build.',
      'arena.cta.net': '⚔ Play Online (Matchmaking)',
      'arena.cta.solo': '🎮 Solo / Local 2-Player',
      'arena.cta.itch': '⬇ itch.io Download / Support',
      'arena.shot.alt1': 'Wulin Arena gameplay: heavy punch connecting',
      'arena.shot.alt2': 'Light kick',
      'arena.shot.alt3': 'Super move close-up',
      'arena.s1.title': 'A fighter built the proper way',
      'arena.s1.lead': 'Not a reskinned mini-game. Frame data, hitboxes, cancel windows, hitstun and combo counters all follow real fighting-game rules.',
      'arena.c1.b': 'Six original fighters',
      'arena.c1.s': 'Longying, Tiesha, Baihe, Zuixian, Xiewei, Shiseng — all drawn for this site, each with their own moves, voice and home stage.',
      'arena.c2.b': 'Six home stages',
      'arena.c2.s': 'Bell temple, armory, snow ridge, tavern, desert and night battle. Ground, sky and music change with the fighter and the round.',
      'arena.c3.b': 'Eleven-move system',
      'arena.c3.s': 'Fireball, dragon punch, hurricane kick and supers, plus originals like the beam blade, handspin, rising dragon, phantom strike and wind-fire wheel.',
      'arena.c4.b': 'Three ways to play',
      'arena.c4.s': 'Online matchmaking, AI practice, or local 2-player on one keyboard. Queueing never quietly swaps in a bot — you choose AI yourself.',
      'arena.c5.b': 'Hand-drawn motion',
      'arena.c5.s': 'The full character art is rigged and skinned, arms split into rigid parts, frames baked one by one. Hit effects track the actual fist and foot tips.',
      'arena.c6.b': 'Original sound and music',
      'arena.c6.s': 'Three-layer synthesized impact sounds, six stage tracks, six voice sets — all generated procedurally, no external assets.',
      'arena.s2.title': 'Actual gameplay',
      'arena.s2.lead': 'Frames captured straight from the game canvas, no retouching.',
      'arena.s3.title': 'Basic controls',
      'arena.s3.lead': 'Directions are relative to facing: 6 always moves toward the opponent, even when facing left.',
      'arena.k1': 'Back / Forward',
      'arena.k2': 'Jump / Crouch',
      'arena.k3': 'Light Punch / Heavy Punch',
      'arena.k4': 'Light Kick / Heavy Kick',
      'arena.k5': 'Fireball',
      'arena.k6': 'Dragon Punch',
      'arena.k7': 'Dodge (invincible)',
      'arena.k8': 'Guard Crush',
      'arena.k9': 'Beam Blade',
      'arena.k10': 'Handspin',
      'arena.k11': 'Phantom Strike',
      'arena.k12': 'Wind-Fire Wheel',
      'arena.itch.movelist': 'Full move list on itch.io →',
      'arena.footer': 'Character art from <a href="/" style="color:var(--gold)">smallfigure.com</a> · Code, animation, sound and music by the author · Support the dev by grabbing the paid build on itch.io'
    }
  };

  var current = 'zh';
  var listeners = [];

  function detect() {
    try {
      var saved = localStorage.getItem(STORE_KEY);
      if (saved && LANGS.indexOf(saved) !== -1) return saved;
    } catch (e) { /* 隐私模式 */ }
    var nav = (navigator.language || 'zh').toLowerCase();
    return nav.indexOf('zh') === 0 ? 'zh' : 'en';
  }

  function fill(tpl, vars) {
    if (!vars) return tpl;
    return tpl.replace(/\{(\w+)\}/g, function (m, k) {
      return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m;
    });
  }

  function t(key, vars) {
    var d = DICT[current] || DICT.zh;
    var s = Object.prototype.hasOwnProperty.call(d, key) ? d[key] : (DICT.zh[key] || key);
    return fill(s, vars);
  }

  /* ---------- 静态文案绑定 ---------- */
  function applyStatic() {
    document.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en';
    var nodes = document.querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-ph],[data-i18n-title],[data-i18n-aria],[data-i18n-content],[data-i18n-alt]');
    Array.prototype.forEach.call(nodes, function (el) {
      var k;
      if ((k = el.getAttribute('data-i18n'))) el.textContent = t(k);
      if ((k = el.getAttribute('data-i18n-html'))) el.innerHTML = t(k);
      if ((k = el.getAttribute('data-i18n-ph'))) el.setAttribute('placeholder', t(k));
      if ((k = el.getAttribute('data-i18n-title'))) el.setAttribute('title', t(k));
      if ((k = el.getAttribute('data-i18n-aria'))) el.setAttribute('aria-label', t(k));
      if ((k = el.getAttribute('data-i18n-content'))) el.setAttribute('content', t(k));
      if ((k = el.getAttribute('data-i18n-alt'))) el.setAttribute('alt', t(k));
    });
  }

  function notify() {
    listeners.forEach(function (fn) { try { fn(current); } catch (e) { /* 单个监听出错不影响其他 */ } });
  }

  function setLang(l) {
    if (LANGS.indexOf(l) === -1 || l === current) return;
    current = l;
    try { localStorage.setItem(STORE_KEY, l); } catch (e) { /* 存不了就用当前会话 */ }
    applyStatic();
    syncToggle();
    notify();
  }

  /* ---------- 切换按钮 ---------- */
  function syncToggle() {
    var btns = document.querySelectorAll('.lang-btn');
    Array.prototype.forEach.call(btns, function (b) {
      var on = b.dataset.lang === current;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function initToggle() {
    var boxes = document.querySelectorAll('.lang-toggle');
    Array.prototype.forEach.call(boxes, function (box) {
      box.addEventListener('click', function (e) {
        var btn = e.target.closest('.lang-btn');
        if (btn) setLang(btn.dataset.lang);
      });
    });
    syncToggle();
  }

  /* ---------- 导出 ---------- */
  window.SF = {
    t: t,
    lang: function () { return current; },
    setLang: setLang,
    onChange: function (fn) { listeners.push(fn); },
    locale: function () { return current === 'zh' ? 'zh-CN' : 'en-US'; }
  };

  current = detect();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { applyStatic(); initToggle(); });
  } else {
    applyStatic(); initToggle();
  }
})();
