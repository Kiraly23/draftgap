"""Second simulateur, écrit sans regarder src/ : pas de temps de 1 ms, nombres
recopiés des textes du jeu 16.24. Il ne couvre que quelques builds simples.
Conditions parfaites, rune Tempo mortel, coup de grâce, alacrité pleine."""
import json, sys

STEP = 0.001
def grow(g, n): return g * (n - 1) * (0.7025 + 0.0175 * (n - 1))
def lin(a, b, n): return a + (b - a) * (n - 1) / 17
def red(x): return 100 / (100 + max(0, x))

ITEMS = {  # ad, ap, as, crit
    'zerk': (0, 0, .30, 0), 'kraken': (45, 0, .40, 0), 'guinsoo': (30, 30, .25, 0),
    'terminus': (30, 0, .35, 0), 'botrk': (40, 0, .25, 0), 'nashor': (0, 80, .5, 0),
    'ie': (75, 0, 0, .25), 'pd': (0, 0, .65, .25), 'wits': (0, 0, .5, 0),
    'rabadon': (0, 130, 0, 0), 'dusk': (0, 60, .2, 0), 'void': (0, 95, 0, 0),
    'sorc': (0, 0, 0, 0),
}

def run(champ, level, items, hp0, armor, mr, spells):
    kai = champ == 'kaisa'
    ad0 = (59 + grow(2.6, level)) if kai else (61 + grow(3.1, level))
    base_as = .644 if kai else .665
    wind = .25 / 1.552 if kai else .3 - .13377659
    stats = [sum(ITEMS[i][k] for i in items) for k in range(4)]
    ad, ap, ias, crit = stats
    if 'rabadon' in items: ap *= 1.3
    q_evo = ad + (grow(2.6, level) if kai else 0) >= 100
    adapt_ad = ad >= ap
    if adapt_ad: ad += 5.4
    else: ap += 9 * (1.3 if 'rabadon' in items else 1)
    bonus = ias + .18 + .10 + grow(1.8 if kai else 2.65, level) / 100
    if not kai: bonus += .25  # Q rang 5 (niveau 13)
    critdmg = 2 + (.3 if 'ie' in items else 0)
    hp = hp0
    tempo = rage = ph = krak = plasma = dark = n = 0
    light = True
    until = {'w': -1, 'shred': -1, 'e': -1}
    ready = {'Q': 0, 'W': 0}
    log = {}
    def dmg(kind, x, now):
        nonlocal hp
        s = (1 - .32) if now < until['shred'] else 1   # Q rang 5
        pen = 1 - .1 * dark
        flat = 12 * ('sorc' in items); void = .6 if 'void' in items else 1
        m = red(armor * s * pen) if kind == 'p' else red(mr * s * pen * void - flat)
        if hp / hp0 < .4: m *= 1.08
        hp = max(0, hp - x * m)
    def onhit(now):
        nonlocal plasma, hp
        if kai:
            dmg('m', lin(4, 30, level) + .12 * ap + plasma * (lin(1, 8, level) + .03 * ap), now)
            if plasma == 4:
                plasma = 0
                dmg('m', (.15 + .0006 * ap) * (hp0 - hp), now)
            else: plasma += 1
        elif now < until['w']:
            dmg('m', (.06 + .00015 * ap) * hp0, now)
        if 'botrk' in items: dmg('p', .06 * hp, now)
        if 'guinsoo' in items: dmg('m', 30, now)
        if 'terminus' in items: dmg('m', 30 + .1 * ad + .1 * ap, now)
        if 'nashor' in items: dmg('m', 15 + .15 * ap, now)
        if 'wits' in items: dmg('m', 45, now)
    def speed():
        b = bonus + .04 * tempo + (.08 * rage if 'guinsoo' in items else 0)
        return b, min(3.003, base_as * (1 + b))
    next_attack = 0; landing = None
    haste = 20 * ('dusk' in items) + 15 * ('nashor' in items)
    cd = lambda x: x * 100 / (100 + haste)
    ready['R'] = 0; mana = 325 + grow(40, level); shots = 0
    armed = False; blade_ready = 0; what = None
    casting = None
    ms = 0
    while ms <= 15000 and hp > 0:
        now = ms * STEP
        if casting and now >= casting - 1e-9:
            casting = None
            if 'dusk' in items and now >= blade_ready: armed = True
            if what == 'Q':
                # les dégâts du Q partent avant sa réduction de défenses
                dmg('m', 260 + .9 * ap, now); until['shred'] = now + 4
            else:
                gone = (hp0 - hp) / hp0
                dmg('m', (140 + .4 * ap + .75 * ad) * (2 if gone > .6 else 1 + .8333 * gone), now)
        if landing is not None and now >= landing - 1e-9 and not casting:
            landing = None; n += 1
            b, _ = speed()
            if tempo == 6: dmg('p' if adapt_ad else 'm', lin(6, 24, level) * (1 + b), now)
            else: tempo += 1
            onhit(now)
            dmg('p', (ad0 + ad) * (1 + crit * (critdmg - 1)), now)
            if armed:
                armed = False; blade_ready = now + 1.5
                dmg('m', .75 * ad0 + .1 * ap, now); onhit(now)
            if 'kraken' in items:
                krak += 1
                if krak == 3:
                    krak = 0
                    base = (150 + 5 * max(0, level - 8)) * .8
                    dmg('p', base * (1 + .75 * (hp0 - hp) / hp0), now)
            if 'guinsoo' in items:
                if rage < 4: rage += 1
                elif ph == 2: ph = 0; onhit(now)
                else: ph += 1
            if 'terminus' in items:
                if not light: dark = min(3, dark + 1)
                light = not light
        if landing is None and not casting and hp > 0:
            if kai and 'Q' in spells and now >= ready['Q'] - 1e-9:
                ready['Q'] = now + 6
                each = 95 + .55 * ad + .15 * ap
                dmg('p', each * (1 + (11 if q_evo else 5) * .25), now)
            if not kai and 'W' in spells and now >= ready['W'] - 1e-9:
                ready['W'] = now + cd(17); until['w'] = now + 8; mana -= 40
                if 'dusk' in items and now >= blade_ready: armed = True
            if not kai and 'Q' in spells and now >= ready['Q'] - 1e-9:
                ready['Q'] = now + cd(7); casting = now + .25; what = 'Q'; mana -= 40
            elif 'R' in spells and now >= ready['R'] - 1e-9 and mana >= 40 * (shots + 1):
                shots += 1; mana -= 40 * shots
                ready['R'] = now + cd(1.5); casting = now + .25; what = 'R'
            elif now >= next_attack - 1e-9 and hp > 0:
                period = 1 / speed()[1]
                landing = now + period * wind
                next_attack = now + period
        ms += 1
    return dict(kill=now if hp <= 0 else None, dealt=hp0 - hp, attacks=n)

CASES = [
    ('kaisa', 13, ['zerk', 'kraken', 'guinsoo', 'terminus'], 3000, 100, 60, 'Q'),
    ('kaisa', 13, ['zerk', 'guinsoo', 'nashor', 'rabadon'], 4000, 80, 80, 'Q'),
    ('kaisa', 13, ['zerk', 'ie', 'pd', 'kraken'], 3000, 60, 40, 'Q'),
    ('kogmaw', 13, ['zerk', 'guinsoo', 'botrk', 'terminus'], 4500, 180, 100, 'W'),
    ('kogmaw', 13, ['zerk', 'guinsoo', 'wits', 'nashor'], 4500, 180, 100, 'WQ'),
    ('kogmaw', 13, ['zerk', 'ie', 'pd', 'botrk'], 3000, 100, 60, 'WQ'),
    ('kogmaw', 13, ['sorc', 'dusk', 'nashor', 'void'], 4500, 180, 100, 'WQ'),
    ('kogmaw', 13, ['sorc', 'dusk', 'nashor', 'void'], 4500, 180, 100, 'WQR'),
]
if __name__ == '__main__':
    json.dump([dict(champion=c[0], level=c[1], items=c[2], hp=c[3], armor=c[4],
                    mr=c[5], rotation=c[6], **run(*c)) for c in CASES],
              open(sys.argv[1], 'w'), indent=1)
