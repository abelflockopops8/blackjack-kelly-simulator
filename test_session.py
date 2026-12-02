import unittest
from app import Session, settings


def config(mode='manual', rounds=3):
    return settings({'bankroll':1000,'decks':6,'samples':100,'seed':42,
                     'rounds':rounds,'fraction':.5,'mode':mode,'speed':'instant','stats':['roi']})


class TestSession(unittest.TestCase):
    def test_manual(self):
        s=Session(config())
        initial=s.state()['advice']
        s.deal(10)
        while not s.game.done:
            s.act(s.game.hint())
        self.assertEqual(len(s.history),1)
        self.assertAlmostEqual(s.bank,1000+10*s.game.result)
        self.assertEqual(s.history[0]['recommended'],initial['bet'])
        s.stop()
        self.assertTrue(s.state()['complete'])
        self.assertEqual(s.state()['config']['stats'],['roi'])

    def test_bot(self):
        s=Session(config('bot',5))
        s.bot_batch(20)
        self.assertEqual(len(s.history),5)
        self.assertTrue(s.state()['complete'])
        self.assertEqual(len(s.state()['history']),5)
        self.assertTrue(all(r['bet']>=0 for r in s.history))

    def test_invalid_stake(self):
        s=Session(config())
        for bet in [-1,126,float('nan')]:
            with self.assertRaises(ValueError):
                s.deal(bet)

    def test_reproducible(self):
        a,b=Session(config('bot')),Session(config('bot'))
        a.bot_batch(3)
        b.bot_batch(3)
        self.assertEqual(a.history,b.history)

    def test_zero_stake(self):
        s=Session(config(rounds=1))
        s.deal(0)
        while not s.game.done:
            s.act(s.game.hint())
        self.assertEqual(s.bank,1000)
        self.assertTrue(s.state()['complete'])
