# -*- coding: utf-8 -*-
"""给首页游戏按钮 + /arena 介绍页补齐中英双语（可重复执行）"""
import re, shutil, os

ROOT = 'D:/WB/smallfigure.com'

ZH = {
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
    'arena.k1': '后退 / 前进', 'arena.k2': '跳 / 蹲',
    'arena.k3': '轻拳 / 重拳', 'arena.k4': '轻脚 / 重脚',
    'arena.k5': '波动拳', 'arena.k6': '升龙',
    'arena.k7': '闪身（无敌）', 'arena.k8': '崩防撞',
    'arena.k9': '光波刃', 'arena.k10': '倒立风车',
    'arena.k11': '影袭', 'arena.k12': '风火轮',
    'arena.itch.movelist': '在 itch.io 查看完整出招表 →',
    'arena.footer': '角色立绘来自 <a href="/" style="color:var(--gold)">smallfigure.com</a> · 游戏代码、动作、音效与配乐由作者原创 · 支持开发者请到 itch.io 下载付费版',
}

EN = {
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
    'arena.k1': 'Back / Forward', 'arena.k2': 'Jump / Crouch',
    'arena.k3': 'Light Punch / Heavy Punch', 'arena.k4': 'Light Kick / Heavy Kick',
    'arena.k5': 'Fireball', 'arena.k6': 'Dragon Punch',
    'arena.k7': 'Dodge (invincible)', 'arena.k8': 'Guard Crush',
    'arena.k9': 'Beam Blade', 'arena.k10': 'Handspin',
    'arena.k11': 'Phantom Strike', 'arena.k12': 'Wind-Fire Wheel',
    'arena.itch.movelist': 'Full move list on itch.io →',
    'arena.footer': 'Character art from <a href="/" style="color:var(--gold)">smallfigure.com</a> · Code, animation, sound and music by the author · Support the dev by grabbing the paid build on itch.io',
}

assert set(ZH) == set(EN), 'zh/en keys mismatch'


def js_lines(d):
    out = []
    for k, v in d.items():
        assert "'" not in v, 'single quote in ' + k
        out.append("      '%s': '%s'" % (k, v))
    return ',\n'.join(out)


# ---------- 1. i18n.js 字典 + selector 增强 ----------
p = ROOT + '/i18n.js'
s = open(p, encoding='utf-8').read()
if "'hero.arena.cta'" not in s:
    zh_anchor = "      'lang.label': '语言'\n    },\n    en: {"
    en_anchor = "      'lang.label': 'Language'\n    }\n  };"
    assert zh_anchor in s and en_anchor in s
    s = s.replace(zh_anchor, "      'lang.label': '语言',\n" + js_lines(ZH) + "\n    },\n    en: {", 1)
    s = s.replace(en_anchor, "      'lang.label': 'Language',\n" + js_lines(EN) + "\n    }\n  };", 1)
    s = s.replace(
        "'[data-i18n],[data-i18n-ph],[data-i18n-title],[data-i18n-aria],[data-i18n-content]'",
        "'[data-i18n],[data-i18n-html],[data-i18n-ph],[data-i18n-title],[data-i18n-aria],[data-i18n-content],[data-i18n-alt]'")
    s = s.replace(
        "if ((k = el.getAttribute('data-i18n-content'))) el.setAttribute('content', t(k));",
        "if ((k = el.getAttribute('data-i18n-content'))) el.setAttribute('content', t(k));\n      if ((k = el.getAttribute('data-i18n-alt'))) el.setAttribute('alt', t(k));")
    open(p, 'w', encoding='utf-8').write(s)
    print('i18n.js patched:', len(ZH), 'new keys x2, selector +html/+alt')
shutil.copyfile(p, ROOT + '/_site/i18n.js')

# ---------- 2. 首页按钮 + 破 i18n.js 缓存 ----------
for f in ['index.html', '_site/index.html']:
    p = ROOT + '/' + f
    s = open(p, encoding='utf-8').read()
    old = '<a class="hero-cta btn ghost" href="/net/" style="margin-top:28px">⚔ 武林争锋 · 联网对战</a>'
    new = '<a class="hero-cta btn ghost" href="/net/" style="margin-top:28px"><span data-i18n="hero.arena.cta">⚔ 武林争锋 · 联网对战</span></a>'
    if old in s:
        s = s.replace(old, new, 1)
    s = s.replace('i18n.js?v=7', 'i18n.js?v=8')
    open(p, 'w', encoding='utf-8').write(s)
    print(f, 'patched:', 'data-i18n="hero.arena.cta"' in s, 'v=8' in s)

# ---------- 3. /arena 介绍页双语 ----------
p = ROOT + '/arena.html'
s = open(p, encoding='utf-8').read()
if 'data-i18n="arena.cta.net"' not in s:
    s = s.replace('<style>\n', '''<style>
.lang-toggle{display:inline-flex;gap:6px}
.lang-btn{background:transparent;border:1px solid rgba(232,182,76,.35);color:var(--dim);font-size:12px;padding:4px 10px;border-radius:4px;cursor:pointer;font-family:inherit}
.lang-btn.active{color:#0a0d13;background:var(--gold);border-color:var(--gold)}
''', 1)
    s = s.replace('<title>武林争锋 · 原创角色联网格斗 | smallfigure</title>',
                  '<title data-i18n="arena.title">武林争锋 · 原创角色联网格斗 | smallfigure</title>')
    s = s.replace('<meta name="description"', '<meta data-i18n-content="arena.meta.desc" name="description"')
    s = s.replace('<meta property="og:title"', '<meta data-i18n-content="arena.og.title" property="og:title"')
    s = s.replace('<meta property="og:description"', '<meta data-i18n-content="arena.og.desc" property="og:description"')
    s = s.replace(
        '  <span class="brand">smallfigure <em>/ 武林争锋</em></span>\n  <a class="back" href="/">← 返回素材图鉴</a>',
        '  <span class="brand">smallfigure <em data-i18n="arena.brand">/ 武林争锋</em></span>\n'
        '  <div style="display:flex;align-items:center;gap:16px">\n'
        '    <div class="lang-toggle">\n'
        '      <button class="lang-btn" type="button" data-lang="zh" aria-pressed="true">中文</button>\n'
        '      <button class="lang-btn" type="button" data-lang="en" aria-pressed="false">EN</button>\n'
        '    </div>\n'
        '    <a class="back" href="/" data-i18n="arena.back">← 返回素材图鉴</a>\n'
        '  </div>')
    s = s.replace('<h1>武林争锋</h1>', '<h1 data-i18n="arena.h1">武林争锋</h1>')
    s = s.replace('<p class="desc">用本站原创人物立绘', '<p class="desc" data-i18n="arena.desc">用本站原创人物立绘')
    s = s.replace('href="/net/">⚔ 联网对战（真人匹配）', 'href="/net/" data-i18n="arena.cta.net">⚔ 联网对战（真人匹配）')
    s = s.replace('href="/play/">🎮 单机 / 本地双人', 'href="/play/" data-i18n="arena.cta.solo">🎮 单机 / 本地双人')
    s = s.replace('rel="noopener">⬇ itch.io 下载 / 支持', 'rel="noopener" data-i18n="arena.cta.itch">⬇ itch.io 下载 / 支持')
    s = s.replace('alt="武林争锋实机画面：重拳命中"', 'data-i18n-alt="arena.shot.alt1" alt="武林争锋实机画面：重拳命中"')
    s = s.replace('alt="轻脚踢击"', 'data-i18n-alt="arena.shot.alt2" alt="轻脚踢击"')
    s = s.replace('alt="超必杀特写"', 'data-i18n-alt="arena.shot.alt3" alt="超必杀特写"')
    s = s.replace('<h2>这是一款认真做的格斗游戏</h2>', '<h2 data-i18n="arena.s1.title">这是一款认真做的格斗游戏</h2>')
    s = s.replace('<p class="lead">不是换皮小游戏', '<p class="lead" data-i18n="arena.s1.lead">不是换皮小游戏')
    # 6 张卡片
    for i in range(1, 7):
        s = re.sub(r'(<div class="card"><b)>([^<]*)(</b><span)(?: data-i18n="arena\.c\d+\.s")?>([^<]*)(</span></div>)',
                   lambda m, i=i: m.group(1) + ' data-i18n="arena.c%d.b">%s%s>%s%s' % (i, m.group(2), m.group(3), m.group(4), m.group(5)),
                   s, count=1)
    # 上面只给 <b> 加 key，再给 <span> 加 key
    for i in range(1, 7):
        s = re.sub(r'(<div class="card"><b data-i18n="arena\.c%d\.b">[^<]*</b><span)>' % i,
                   r'\1 data-i18n="arena.c%d.s">' % i, s, count=1)
    s = s.replace('<h2>实机画面</h2>', '<h2 data-i18n="arena.s2.title">实机画面</h2>')
    s = s.replace('<p class="lead">直接从游戏画布抓帧', '<p class="lead" data-i18n="arena.s2.lead">直接从游戏画布抓帧')
    s = s.replace('<h2>基本操作</h2>', '<h2 data-i18n="arena.s3.title">基本操作</h2>')
    s = s.replace('<p class="lead">方向是相对朝向的', '<p class="lead" data-i18n="arena.s3.lead">方向是相对朝向的')
    # 12 个按键标签
    k = [0]
    def key_sub(m):
        k[0] += 1
        return '%s <span data-i18n="arena.k%d">%s</span></div>' % (m.group(1), k[0], m.group(2))
    s = re.sub(r'(<div><kbd>[^<]*</kbd>) ([^<]*)(</div>)', key_sub, s)
    s = s.replace('rel="noopener">在 itch.io 查看完整出招表 →',
                  'rel="noopener" data-i18n="arena.itch.movelist">在 itch.io 查看完整出招表 →')
    s = s.replace('<footer>\n  角色立绘来自', '<footer data-i18n-html="arena.footer">\n  角色立绘来自')
    s = s.replace('</body>', '<script src="/i18n.js?v=8"></script>\n</body>')
    open(p, 'w', encoding='utf-8').write(s)
    print('arena.html patched, data-i18n count =', s.count('data-i18n'))
shutil.copyfile(p, ROOT + '/_site/arena.html')
print('DONE')
