"""Second simulateur, écrit sans regarder src/ : pas de temps de 1 ms, nombres
recopiés des textes du jeu 16.24. Il ne couvre que les builds de CASES.
Alacrité pleine ; critiques comptés en moyenne."""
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
    'sorc': (0, 0, 0, 0), 'bow': (7, 0, .15, 0), 'yuntal': (50, 0, .45, .25),
    'dominik': (35, 0, 0, .25), 'collector': (50, 0, 0, .25),
    'hexo': (55, 0, 0, .25), 'cyclo': (55, 0, 0, 0), 'axiom': (55, 0, 0, 0), 'crypt': (0, 75, 0, 0), 'shadow': (0, 110, 0, 0), 'navori': (0, 0, .4, .25), 'trinity': (36, 0, .30, 0),
}

# ad, gain d'ad, vitesse, ratio, gain de vitesse, préparation du coup, mana, gain
BASE = {
    'kaisa': (59, 2.6, .644, .644, 1.8, .25 / 1.552, 345, 40),
    'kogmaw': (61, 3.1, .665, .665, 2.65, .3 - .13377659, 325, 40),
    'jinx': (59, 3, .625, .625, 1, .28333 / 1.6, 260, 50),
    'xayah': (60, 3, .658, .658, 3.9, .176875, 340, 40),
    'vayne': (60, 2.35, .658, .67, 2.8, .3 - .12456, 232, 35),
    'ezreal': (60, 3.75, .625, .625, 2.5, .3 - .11161, 375, 70),
}
# Niveau 13 : deux compétences au rang 5, la troisième au rang 1, R au rang 2.
SPELLS = {  # recharge, mana
    'jinx': dict(W=(4, 60), R=(65, 100)),
    'xayah': dict(Q=(10, 35), W=(14, 40), E=(8, 20), R=(120, 100)),
    'vayne': dict(Q=(2, 30), E=(20, 90), R=(85, 80)),
    'ezreal': dict(Q=(4.5, 40), W=(8, 50), R=(105, 100)),
}

def run(champ, level, items, hp0, armor, mr, spells, rune='tempo', slot='fin',
        uptime=1, acc=1, iso=1, bonus_hp=0):
    kai = champ == 'kaisa'
    kog = champ == 'kogmaw'
    a0, ag, base_as, ratio, asg, wind, m0, mg = BASE[champ]
    ad0 = a0 + grow(ag, level)
    stats = [sum(ITEMS[i][k] for i in items) for k in range(4)]
    ad, ap, ias, crit = stats
    if 'rabadon' in items: ap *= 1.3
    q_evo = ad + grow(ag, level) >= 100
    w_evo = ap >= 100
    adapt_ad = ad >= ap
    if adapt_ad: ad += 5.4
    else: ap += 9 * (1.3 if 'rabadon' in items else 1)
    bonus = ias + .18 + .10 + grow(asg, level) / 100
    if kog: bonus += .25  # Q rang 5 (niveau 13)
    critdmg = 2 + (.3 if 'ie' in items else 0)
    hp = hp0
    blades = 0; blades_ready = 0; added = 0; last_hit = last_proc = -1; seen = 0
    flurry_until = -1; flurry_ready = 0; e_until = -1; share = 0.0
    lethality = 10 * ('collector' in items) + 18 * ('axiom' in items) + 10 * ('cyclo' in items)
    volt = 100; volt_until = -1  # le combat commence chargé
    tempo = rage = ph = krak = plasma = dark = n = 0
    light = True
    until = {'w': -1, 'shred': -1, 'e': -1}
    ready = {'Q': 0, 'W': 0}
    state = dict(stack=0, rocket='F' in spells, feathers=[], quick=0, storm=-1, bolts=0,
                 hour=-1, tumble=None, pas=0, orb=0, seen=0, pas_at=0, shot=0)
    def dmg(kind, x, now):
        nonlocal hp
        s = (1 - .32) if now < until['shred'] else 1   # Q rang 5
        pen = 1 - .1 * dark
        flat = 12 * ('sorc' in items) + 15 * ('shadow' in items)
        void = (.6 if 'void' in items else 1) * (.7 if 'crypt' in items else 1)
        dom = .65 if 'dominik' in items else 1
        if kind == 't': m = 1
        else: m = red(armor * s * pen * dom - lethality - 12 * (now < volt_until)) if kind == 'p' else red(mr * s * pen * void - flat)
        left = hp / hp0
        if slot == 'fin' and left < .4: m *= 1.08
        if slot == 'début' and left > .6: m *= 1.08
        if 'dominik' in items: m *= 1 + .15 * min(1, bonus_hp / 1500)
        if 'shadow' in items and kind != 'p' and left < .4: m *= 1.2
        hp = max(0, hp - x * m)
        if 'collector' in items and hp < .05 * hp0: hp = 0
    def on_attack(count, now, critical):
        # attaque ou Q d'Ezreal : Kraken, Guinsoo et rafale de Yun Tal
        nonlocal krak, rage, ph, flurry_until, flurry_ready, last_proc
        def kraken(k):
            nonlocal krak
            if 'kraken' not in items: return
            krak += k
            if krak >= 3 - 1e-9:
                krak -= 3
                base = (150 + 5 * max(0, level - 8)) * .8
                dmg('p', base * (1 + .75 * (hp0 - hp) / hp0), now)
        kraken(count)
        if 'guinsoo' in items:
            if rage < 4: rage = min(4, rage + count)
            else:
                ph += count
                if ph >= 3 - 1e-9: ph -= 3; onhit(now); kraken(1)
        if 'yuntal' in items and count:
            if now >= flurry_ready: flurry_until = now + 6; flurry_ready = now + 30
            else: flurry_ready -= count * (1 + critical)
        last_proc = now
    def mark(count, now):
        nonlocal plasma, seen
        if now - seen > 4: plasma = 0
        seen = now
        for _ in range(count):
            if plasma == 4:
                plasma = 0
                dmg('m', (.15 + .0006 * ap) * (hp0 - hp), now)
            else: plasma += 1
    def bolt(now):
        if now - state['seen'] > 3.5: state['bolts'] = 0
        state['seen'] = now
        state['bolts'] += 1
        if state['bolts'] == 3:
            state['bolts'] = 0
            dmg('t', max(100, .1 * hp0), now)
    def crits(): return crit * (critdmg - 1)
    def spellblade(now):
        nonlocal armed, blade_ready
        if not armed: return
        armed = False; blade_ready = now + 1.5
        if 'trinity' in items: dmg('p', 2 * ad0, now)
        else: dmg('m', .75 * ad0 + .1 * ap, now); onhit(now)
    def finish(key, now):
        nonlocal ad, hp
        if champ == 'jinx' and key == 'W': dmg('p', (210 + 1.4 * (ad0 + ad)) * acc, now)
        elif champ == 'jinx':  # part de charge supposée : 0,3
            low, high = 35 + .12 * ad, 350 + 1.2 * ad
            dmg('p', (low + .3 * (high - low) + .3 * (hp0 - hp)) * acc, now)
        elif champ == 'xayah':
            state['quick'] = min(5, state['quick'] + 3)
            f = state['feathers']
            if key == 'W': state['storm'] = now + 4
            elif key == 'E':
                k = sum(end > now for end in f); f.clear()
                one = (110 + .4 * ad) * (1 + .5 * crits())
                dmg('p', acc * sum(one * max(.1, 1 - .05 * i) for i in range(k)), now)
            elif key == 'Q': dmg('p', 2 * (45 + .5 * ad) * acc, now); f += [now + 6] * 2
            else: dmg('p', (300 + ad) * acc, now); f += [now + 6] * 5
        elif champ == 'vayne':
            if key == 'Q':
                state['tumble'] = now + 3
                ready['Q'] = float('inf')
            elif key == 'R':
                state['hour'] = now + 10; ad += 50
            else: dmg('p', 50 + .5 * ad, now); bolt(now)
        elif champ == 'ezreal':
            state['pas'] = min(5, (0 if now - state['pas_at'] > 6 else state['pas']) + acc); state['pas_at'] = now
            if key == 'W': state['orb'] = acc; return
            if key == 'R': dmg('m', (600 + 1.1 * ad + 1.2 * ap) * acc, now)
            else:
                dmg('p', (120 + 1.3 * (ad0 + ad) + .4 * ap) * acc, now)
                before = hp; onhit(now); spellblade(now)
                hp = before - (before - hp) * acc
                on_attack(acc, now, 0)
                for k in 'QWER': ready[k] -= 1.5 * acc
            orb(acc, now)
    def orb(part, now):
        if state['orb'] > 0: dmg('m', (80 + 1.15 * ad + ap) * state['orb'] * part, now)
        state['orb'] *= 1 - part
    def onhit(now):
        nonlocal plasma, hp, seen
        if kai:
            if now - seen > 4: plasma = 0
            seen = now
            dmg('m', lin(4, 30, level) + .12 * ap + plasma * (lin(1, 8, level) + .03 * ap), now)
            mark(1, now)
        elif champ == 'vayne': bolt(now)
        elif now < until['w']:
            dmg('m', (.06 + .00015 * ap) * hp0, now)
        if 'botrk' in items: dmg('p', .06 * hp, now)
        if 'guinsoo' in items: dmg('m', 30, now)
        if 'terminus' in items: dmg('m', 30 + .1 * ad + .1 * ap, now)
        if 'nashor' in items: dmg('m', 15 + .15 * ap, now)
        if 'wits' in items: dmg('m', 45, now)
    clock = 0; e_speed = .8  # au niveau 13 : Q et E rang 5, W rang 1
    def speed():
        b = bonus + .04 * tempo + (.08 * rage if 'guinsoo' in items else 0)
        b += .3 * (clock < flurry_until) + e_speed * (clock < e_until)
        b += .6 * (blades > 0)
        if champ == 'jinx' and not state['rocket']: b += 1.3 * max(0, state['stack'] - int((clock - state['shot']) / 2.5)) / 3
        if champ == 'xayah' and clock < state['storm']: b += .55
        if champ == 'ezreal' and clock - state['pas_at'] <= 6: b += .1 * state['pas']
        raw = base_as + ratio * b * (.9 if state['rocket'] else 1)
        return b, raw if blades > 0 else min(3.003, raw)
    free = 0; next_attack = 0; landing = None; moving = 0  # fin du déplacement
    haste = 15 * ('trinity' in items) + 20 * ('dusk' in items) + 15 * ('nashor' in items) + 20 * ('crypt' in items) + 20 * ('axiom' in items) + 10 * ('cyclo' in items)
    cd = lambda x: x * 100 / (100 + haste)
    ready['R'] = 0; ready['E'] = 0; mana = m0 + grow(mg, level); shots = 0
    armed = False; blade_ready = 0; what = None
    casting = None
    ms = 0
    while ms <= 15000 and hp > 0:
        now = clock = ms * STEP
        if state['tumble'] is not None and now > state['tumble']:
            ready['Q'] = state['tumble'] + state['tumble_cd']
            state['tumble'] = None
        if state['hour'] > 0 and now >= state['hour'] - 1e-9: state['hour'] = -1; ad -= 50
        if casting and now >= casting - 1e-9:
            casting = None; free = now
            if ('dusk' in items or 'trinity' in items) and now >= blade_ready: armed = True
            if champ in SPELLS:
                finish(what, now)
                if champ == 'vayne' and what == 'Q':
                    next_attack = max(now, moving)
                    if blades and added < 2: blades += 1; added += 1
            elif what == 'Q':
                # les dégâts du Q partent avant sa réduction de défenses
                dmg('m', (260 + .9 * ap) * acc, now); until['shred'] = now + 4 * acc
            elif what == 'W':
                dmg('m', (30 + 1.3 * (ad0 + ad) + .45 * ap) * acc, now)
                share += (3 if w_evo else 2) * acc
                n_marks = int(share + 1e-9); share -= n_marks
                mark(n_marks, now)
                if w_evo: ready['W'] -= (ready['W'] - now) * .75 * acc
            elif what == 'E': e_until = now + 4
            else:
                gone = (hp0 - hp) / hp0
                dmg('m', (140 + .4 * ap + .75 * ad) * (2 if gone > .6 else 1 + .8333 * gone) * acc, now)
        if landing is not None and now >= landing - 1e-9 and not casting:
            landing = None; n += 1; free = now
            b, _ = speed()
            if rune != 'tempo': pass
            elif tempo == 6: dmg('p' if adapt_ad else 'm', lin(6, 24, level) * (1 + b), now)
            else: tempo += 1
            if 'cyclo' in items and volt >= 100: volt = 0; volt_until = now + 4; dmg('p', .06 * hp, now)
            onhit(now)
            if state['tumble'] is not None:
                state['tumble'] = None
                ready['Q'] = now + state['tumble_cd']
                dmg('p', 1.25 * (ad0 + ad) + .5 * ap, now)
            if champ == 'ezreal': orb(1, now)
            extra = 1.1 if state['rocket'] else 1.25 if now < state['storm'] else 1
            extra *= 1 + .1 * ('hexo' in items)
            dmg('p', (ad0 + ad) * (1 + crits()) * extra, now)
            state['stack'] = min(3, max(0, state['stack'] - int((now - state['shot']) / 2.5)) + 1); state['shot'] = now
            if state['quick']: state['quick'] -= 1; state['feathers'].append(now + 6)
            spellblade(now)
            on_attack(1, now, crit); volt = min(100, volt + 6)
            if 'terminus' in items:
                if not light: dark = min(3, dark + 1)
                light = not light
            if blades:
                dmg('t', lin(2, 20, level) + .12 * ad + .1 * ap, now)
                blades -= 1
                if not blades: blades_ready = now + 10
            if 'navori' in items:
                for key in 'QWE':
                    if ready[key] > now: ready[key] -= (ready[key] - now) * .15
            if kai: ready['E'] -= .5
            last_hit = now
        if landing is None and not casting and hp > 0:
            if kai and 'Q' in spells and now >= ready['Q'] - 1e-9:
                ready['Q'] = now + 6
                each = 95 + .55 * ad + .15 * ap
                dmg('p', each * (1 + ((12 if q_evo else 6) * iso - 1) * .25), now)
            if kog and 'W' in spells and now >= ready['W'] - 1e-9:
                ready['W'] = now + cd(17); until['w'] = now + 8; mana -= 40
                if 'dusk' in items and now >= blade_ready: armed = True
            if champ in SPELLS:
                for key in spells:
                    if key == 'F' or now < ready[key] - 1e-9 or mana < SPELLS[champ][key][1]: continue
                    # la relance attend un tir tout proche
                    if champ == 'vayne' and key == 'Q' and ready['Q'] > free + 1e-9 and next_attack - ready['Q'] < .5 - 1e-9: continue
                    if champ == 'jinx' and key == 'R' and hp >= hp0 / 2: continue
                    if champ == 'xayah' and key == 'E' and sum(f > now for f in state['feathers']) < 3: continue
                    cool, price = SPELLS[champ][key]
                    mana -= price
                    ready[key] = now + cd(cool) * (.6 if key == 'Q' and now < state['hour'] else 1)
                    if champ == 'vayne' and key == 'Q':
                        state['tumble_cd'] = ready[key] - now
                    b = speed()[0]
                    wait = {'jinxW': max(.4, .6 - .08 * b), 'jinxR': .6, 'xayahQ': max(.1, .25 - .07 * b),
                            'xayahR': 1.5, 'xayahW': 0, 'xayahE': 0, 'vayneR': .4,
                            'ezrealR': 1}.get(champ + key, .25)
                    casting = now + max(wait, STEP); what = key
                    break
            if casting: pass
            elif kai and 'W' in spells and now >= ready['W'] - 1e-9:
                ready['W'] = now + cd(22); casting = now + .4; what = 'W'
            elif kai and 'E' in spells and now >= ready['E'] - 1e-9:
                ready['E'] = now + cd(10); casting = now + max(.6, 1.2 - .4 * speed()[0]); what = 'E'
            elif kog and 'Q' in spells and now >= ready['Q'] - 1e-9:
                ready['Q'] = now + cd(7); casting = now + .25; what = 'Q'; mana -= 40
            elif kog and 'R' in spells and now >= ready['R'] - 1e-9 and mana >= 40 * (shots + 1):
                shots += 1; mana -= 40 * shots
                ready['R'] = now + cd(1.5); casting = now + .25; what = 'R'
            elif now >= next_attack - 1e-9 and hp > 0:
                idle = now - last_hit
                if idle > 6: tempo = max(0, tempo - 1 - int((idle - 6) / .3))
                if idle > 5: dark = 0
                if blades and n and idle > 3: blades = 0; blades_ready = last_hit + 13
                if now - last_proc > 4: rage = ph = krak = 0
                if rune == 'lames' and not blades and now >= blades_ready: blades = 3; added = 0
                period = 1 / speed()[1]
                landing = now + period * wind
                next_attack = now + period / uptime
                moving = landing + period / uptime - period
        ms += 1
    return dict(kill=now if hp <= 0 else None, dealt=hp0 - hp, attacks=n)

CASES = [
    dict(champ='kaisa', items=['zerk', 'kraken', 'guinsoo', 'terminus'], hp0=3000, armor=100, mr=60, spells='Q'),
    dict(champ='kaisa', items=['zerk', 'guinsoo', 'nashor', 'rabadon'], hp0=4000, armor=80, mr=80, spells='Q'),
    dict(champ='kaisa', items=['zerk', 'ie', 'pd', 'kraken'], hp0=3000, armor=60, mr=40, spells='Q'),
    dict(champ='kogmaw', items=['zerk', 'guinsoo', 'botrk', 'terminus'], hp0=4500, armor=180, mr=100, spells='W'),
    dict(champ='kogmaw', items=['zerk', 'guinsoo', 'wits', 'nashor'], hp0=4500, armor=180, mr=100, spells='WQ'),
    dict(champ='kogmaw', items=['zerk', 'ie', 'pd', 'botrk'], hp0=3000, armor=100, mr=60, spells='WQ'),
    dict(champ='kogmaw', items=['sorc', 'dusk', 'nashor', 'void'], hp0=4500, armor=180, mr=100, spells='WQ'),
    dict(champ='kogmaw', items=['sorc', 'dusk', 'nashor', 'void'], hp0=4500, armor=180, mr=100, spells='WQR'),
]
# Les builds des conclusions : mêmes runes, enchaînement, trois cibles, trois conditions.
FOES = [(1910, 73, 45, 120), (3001, 131, 85, 990), (3203, 205, 130, 1140)]
WINNERS = [
    ('kaisa', ['zerk', 'bow', 'yuntal', 'dominik', 'collector'], 'QE'),
    ('kaisa', ['zerk', 'bow', 'yuntal', 'dominik', 'kraken'], 'QE'),
    ('kaisa', ['zerk', 'bow', 'yuntal', 'dominik', 'guinsoo'], 'QE'),
    ('kaisa', ['zerk', 'bow', 'kraken', 'guinsoo', 'terminus'], 'QWE'),
    ('kogmaw', ['sorc', 'bow', 'dusk', 'crypt', 'shadow'], 'WQR'),
    ('kogmaw', ['sorc', 'bow', 'dusk', 'nashor', 'shadow'], 'WQR'),
    ('kogmaw', ['zerk', 'bow', 'guinsoo', 'navori', 'terminus'], 'WQR'),
]
for champ, items, spells in WINNERS:
    for hp, armor, mr, bonus in FOES:
        for uptime, acc, iso in [(1, 1, 1), (.75, .65, .75)]:
            CASES.append(dict(champ=champ, items=items, hp0=hp, armor=armor, mr=mr,
                              spells=spells, rune='lames', slot='début', bonus_hp=bonus,
                              uptime=uptime, acc=acc, iso=iso))
# Les quatre autres tireurs : builds joués et enchaînements complets.
OTHERS = [
    ('jinx', ['zerk', 'bow', 'yuntal', 'ie', 'dominik'], ['', 'WR', 'FWR']),
    ('xayah', ['zerk', 'bow', 'yuntal', 'navori', 'ie'], ['WE', 'RQWE']),
    ('vayne', ['zerk', 'bow', 'botrk', 'guinsoo', 'terminus'], ['Q', 'RQE']),
    ('vayne', ['zerk', 'bow', 'yuntal', 'ie', 'dominik'], ['RQE']),
    ('ezreal', ['zerk', 'bow', 'trinity', 'ie', 'dominik'], ['Q', 'WQR']),
    ('ezreal', ['sorc', 'bow', 'dusk', 'nashor', 'void'], ['WQR']),
]
for champ, items, ways in OTHERS:
    for spells in ways:
        for hp, armor, mr, bonus in FOES:
            for uptime, acc in [(1, 1), (.75, .65)]:
                CASES.append(dict(champ=champ, items=items, hp0=hp, armor=armor, mr=mr,
                                  spells=spells, bonus_hp=bonus, uptime=uptime, acc=acc))
# Leurs builds gagnants et les plus joués, avec les runes du rapport.
FULL = {'jinx': 'WR', 'xayah': 'RQWE', 'vayne': 'RQE', 'ezreal': 'WQR'}
OTHER_WINNERS = [
    ('jinx', ['hexo', 'yuntal', 'dominik']), ('jinx', ['yuntal', 'dominik', 'collector']),
    ('xayah', ['yuntal', 'dominik', 'collector']), ('xayah', ['ie', 'yuntal', 'navori']),
    ('vayne', ['yuntal', 'dominik', 'axiom']), ('vayne', ['yuntal', 'dominik', 'collector']),
    ('vayne', ['guinsoo', 'botrk', 'terminus']),
    ('ezreal', ['yuntal', 'dominik', 'collector']),
    ('vayne', ['dominik', 'collector', 'cyclo']), ('ezreal', ['hexo', 'yuntal', 'dominik']),
]
for champ, items in OTHER_WINNERS:
    for hp, armor, mr, bonus in FOES:
        for uptime, acc in [(1, 1), (.75, .65), (.5, .4)]:
            CASES.append(dict(champ=champ, items=['zerk', 'bow'] + items, hp0=hp, armor=armor,
                              mr=mr, spells=FULL[champ], rune='lames', slot='début',
                              bonus_hp=bonus, uptime=uptime, acc=acc))
if __name__ == '__main__':
    json.dump([dict(**c, level=13, **run(level=13, **c)) for c in CASES],
              open(sys.argv[1], 'w', encoding='utf8'), indent=1, ensure_ascii=False)
