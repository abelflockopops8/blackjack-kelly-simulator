import random


def value(hand):
    """Return the total and whether the hand is soft."""
    total=0
    for c in hand:
        total=total+min(c,10)
    soft=False
    if 1 in hand and total+10<=21:
        total=total+10
        soft=True
    return (total,soft)


def blackjack(hand):
    """Check if the hand is a natural blackjack."""
    if len(hand)==2 and value(hand)[0]==21:
        return True
    return False


def strategy(hand, up, can_split=True, can_double=True):
    up = 11 if up == 1 else min(up, 10)
    total, soft = value(hand)
    if can_split and len(hand) == 2 and hand[0] == hand[1]:
        c = hand[0]
        if c == 1 or (c == 8 and up <= 9) or (c == 9 and up in (2,3,4,5,6,8,9)) or (c == 7 and up <= 7) or (c == 6 and up <= 6) or (c in (2,3) and up <= 7) or (c == 4 and up in (5,6)):
            return 'split'
    if soft:
        if total >= 19:
            return 'stand'
        if total == 18:
            if can_double and up in (3,4,5,6):
                return 'double'
            if up<=8:
                return 'stand'
            return 'hit'
        if can_double and ((total == 17 and 3 <= up <= 6) or (total in (15,16) and 4 <= up <= 6) or (total in (13,14) and 5 <= up <= 6)):
            return 'double'
        return 'hit'
    if total >= 17 or (total >= 13 and up <= 6) or (total == 12 and 4 <= up <= 6):
        return 'stand'
    if can_double and ((total in (10,11) and up <= 9) or (total == 9 and 3 <= up <= 6)):
        return 'double'
    return 'hit'


def new_shoe(decks, rng):
    """Create and shuffle the cards."""
    shoe=[]
    for i in range(4*decks):
        for c in range(1,14):
            shoe.append(c)
    rng.shuffle(shoe)
    return shoe


class Round:
    def __init__(self, shoe):
        self.shoe = shoe
        self.hands = [[shoe.pop()]]
        self.dealer = [shoe.pop()]
        self.hands[0].append(shoe.pop())
        self.stakes = [1]
        self.locked = [False]
        self.index = 0
        self.events = []
        self.natural = blackjack(self.hands[0])
        self.done = False
        self.result = 0
        self.advance()

    def advance(self):
        while self.index < len(self.hands):
            if not self.locked[self.index] and value(self.hands[self.index])[0] < 21:
                return
            self.index += 1
        self.finish()

    def legal(self):
        if self.done:
            return []
        h = self.hands[self.index]
        actions = ['hit', 'stand']
        if len(h) == 2:
            actions.append('double')
            if len(self.hands) < 4 and h[0] == h[1]:
                actions.append('split')
        return actions

    def hint(self):
        actions = self.legal()
        if not actions:
            return None
        return strategy(self.hands[self.index], self.dealer[0], 'split' in actions, 'double' in actions)

    def act(self, action):
        if action not in self.legal():
            raise ValueError('Illegal action')
        i = self.index
        h = self.hands[i]
        self.events.append(f'Hand {i+1}: {action}')
        if action == 'split':
            c = h[0]
            self.hands[i] = [c, self.shoe.pop()]
            self.hands.insert(i+1, [c, self.shoe.pop()])
            self.stakes.insert(i+1, 1)
            self.locked[i] = c == 1
            self.locked.insert(i+1, c == 1)
        elif action == 'stand':
            self.locked[i] = True
        else:
            h.append(self.shoe.pop())
            if action == 'double':
                self.stakes[i] = 2
                self.locked[i] = True
        self.advance()

    def finish(self):
        self.dealer.append(self.shoe.pop())
        dn = blackjack(self.dealer)
        if not self.natural and not dn and any(value(h)[0] <= 21 for h in self.hands):
            while value(self.dealer)[0] < 17:
                self.dealer.append(self.shoe.pop())
        d = value(self.dealer)[0]
        for h,b in zip(self.hands,self.stakes):
            p = value(h)[0]
            if self.natural:
                self.result += 0 if dn else 1.5
            elif dn or p > 21:
                self.result -= b
            elif d > 21 or p > d:
                self.result += b
            elif p < d:
                self.result -= b
        self.done = True


def play(shoe):
    game = Round(shoe)
    while not game.done:
        game.act(game.hint())
    return game.result, game.hands, game.dealer, game.events


def estimate(shoe, n, rng):
    """Estimate the return probabilities by simulation."""
    counts = {}
    for i in range(n):
        sample = shoe.copy()
        rng.shuffle(sample)
        r=play(sample)[0]
        if r not in counts:
            counts[r]=0
        counts[r]=counts[r]+1
    prob={}
    for r in counts:
        prob[r]=counts[r]/n
    return prob


def kelly(prob):
    """Calculate the Kelly fraction using bisection."""
    edge=0
    for r in prob:
        edge=edge+r*prob[r]
    if edge<=0:
        return 0
    lo=0
    hi=0.124999
    for i in range(45):
        f = (lo + hi)/2
        derivative=0
        for r in prob:
            derivative=derivative+prob[r]*r/(1+f*r)
        if derivative > 0:
            lo = f
        else:
            hi = f
    return (lo+hi)/2
