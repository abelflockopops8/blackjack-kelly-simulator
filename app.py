"""Local, single-session virtual blackjack simulator. Python standard library only."""
import json
import random
import math
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from engine import Round, new_shoe, estimate, kelly, value


class Session:
    def __init__(self, config):
        self.config = config
        self.initial = float(config['bankroll'])
        self.bank = self.initial
        self.rng = random.Random(config['seed'])
        self.est_rng = random.Random(config['seed'] + 1)
        self.shoe = new_shoe(config['decks'], self.rng)
        self.history = []
        self.game = None
        self.prob = None
        self.pending = None
        self.bet = 0
        self.before = self.bank
        self.finished = False

    def prepare(self):
        if self.pending is None:
            if len(self.shoe) < max(60, 13 * self.config['decks']):
                self.shoe = new_shoe(self.config['decks'], self.rng)
            self.pending = estimate(self.shoe, self.config['samples'], self.est_rng)
        return self.pending

    def recommend(self, prob, bank):
        return min(bank / 8, math.floor(bank * kelly(prob) * self.config['fraction'] * 100 + 1e-8) / 100)

    def deal(self, bet):
        if self.finished or len(self.history) >= self.config['rounds']:
            raise ValueError('Session is complete')
        if self.game is not None and not self.game.done:
            raise ValueError('Finish the current round first')
        if not math.isfinite(bet) or not 0 <= bet <= self.bank / 8 + 1e-9:
            raise ValueError('Stake outside the permitted exposure')
        self.prob = self.prepare()
        self.pending = None
        self.before = self.bank
        self.bet = bet
        self.game = Round(self.shoe)
        if self.game.done:
            self.settle()

    def act(self, action):
        if self.finished or self.game is None or self.game.done:
            raise ValueError('No active hand')
        self.game.act(action)
        if self.game.done:
            self.settle()

    def settle(self):
        r = self.game.result
        self.bank = max(0, self.before + self.bet * r)
        f = kelly(self.prob)
        edge = sum(r * p for r, p in self.prob.items())
        self.history.append({'round': len(self.history)+1, 'bankroll': self.bank,
                             'bet': self.bet, 'profit': self.bet*r, 'return': r,
                             'edge': edge, 'kelly': f*self.config['fraction'],
                             'recommended': self.recommend(self.prob, self.before)})

    def bot_step(self):
        if self.game is None or self.game.done:
            self.deal(self.recommend(self.prepare(), self.bank))
        else:
            self.act(self.game.hint())

    def bot_batch(self, n):
        target = min(self.config['rounds'], len(self.history) + n)
        while len(self.history) < target:
            self.bot_step()

    def stop(self):
        if self.game is not None and not self.game.done:
            raise ValueError('Finish the current round first')
        self.finished = True

    def state(self):
        g = self.game
        active = g is not None and not g.done
        complete = self.finished or len(self.history) >= self.config['rounds']
        p = self.prob if active or complete else self.prepare()
        bank = self.before if active or complete else self.bank
        info = None
        if p is not None:
            info = {'bank': bank, 'bet': self.recommend(p, bank), 'full': kelly(p),
                    'edge': sum(r*q for r,q in p.items()),
                    'prob': [[r,q] for r,q in sorted(p.items())]}
        game = None
        if g is not None:
            game = {'dealer': g.dealer, 'dealer_total': value(g.dealer)[0],
                    'hands': g.hands, 'totals': [value(h)[0] for h in g.hands],
                    'stakes': g.stakes, 'index': g.index, 'done': g.done,
                    'bet': self.bet, 'result': g.result if g.done else None,
                    'events': g.events, 'legal': g.legal(), 'hint': g.hint()}
        return {'bank': self.bank, 'rounds': len(self.history), 'complete': complete,
                'game': game, 'advice': info, 'history': self.history if complete else [],
                'recent': self.history[-12:], 'total_stakes': sum(r['bet'] for r in self.history),
                'config': self.config}


def settings(data):
    c={}
    for k in ['bankroll','decks','samples','seed','rounds']:
        c[k]=int(data[k])
    c['fraction'] = float(data['fraction'])
    c['mode'] = data['mode']
    c['speed'] = data['speed']
    c['stats'] = data.get('stats', [])
    if not (1 <= c['bankroll'] <= 10000000 and 2 <= c['decks'] <= 8 and
            100 <= c['samples'] <= 5000 and 1 <= c['rounds'] <= 1000 and
            0 <= c['fraction'] <= 1 and c['mode'] in ['manual','bot'] and
            c['speed'] in ['slow','normal','fast','instant']):
        raise ValueError('Invalid settings')
    return c


session = None
lock = Lock()
root = Path(__file__).parent / 'web'


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind, status=200):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        files = {'/': ('index.html','text/html'), '/style.css': ('style.css','text/css'),
                 '/app.js': ('app.js','application/javascript')}
        if self.path not in files:
            return self.reply(b'Not found','text/plain',404)
        name, kind = files[self.path]
        self.reply((root/name).read_bytes(), kind+'; charset=utf-8')

    def do_POST(self):
        global session
        try:
            data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            with lock:
                if self.path == '/start':
                    session = Session(settings(data))
                elif session is None:
                    raise ValueError('Start a session first')
                elif self.path == '/deal':
                    session.deal(float(data['bet']))
                elif self.path == '/action':
                    session.act(data['action'])
                elif self.path == '/step':
                    if session.config['mode'] != 'bot':
                        raise ValueError('Bot mode required')
                    session.bot_step()
                elif self.path == '/batch':
                    if session.config['mode'] != 'bot':
                        raise ValueError('Bot mode required')
                    session.bot_batch(min(20,max(1,int(data['n']))))
                elif self.path == '/stop':
                    session.stop()
                else:
                    raise ValueError('Unknown action')
                out = session.state()
            self.reply(json.dumps(out).encode(), 'application/json')
        except (ValueError, KeyError, TypeError) as e:
            self.reply(json.dumps({'error':str(e)}).encode(),'application/json',400)

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    import webbrowser
    import sys
    args=[]
    for a in sys.argv[1:]:
        if a!='--no-browser':
            args.append(a)
    port=8501
    if len(args)>0:
        port=int(args[0])
    server = ThreadingHTTPServer(('127.0.0.1',port), Handler)
    print(f'Blackjack / Kelly — http://127.0.0.1:{port} (Ctrl+C to stop)')
    if '--no-browser' not in sys.argv:
        webbrowser.open(f'http://127.0.0.1:{port}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
