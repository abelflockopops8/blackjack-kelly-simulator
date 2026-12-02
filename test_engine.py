import unittest
import random
from engine import *

class TestEngine(unittest.TestCase):
    def test_ace(self):
        self.assertEqual(value([1,8]),(19,True))
        self.assertEqual(value([1,8,9]),(18,False))
    def test_negative(self):
        self.assertEqual(kelly({1:.49,-1:.51}),0)
    def test_positive(self):
        self.assertAlmostEqual(kelly({1:.55,-1:.45}),.1,places=7)
    def test_rounds(self):
        rng=random.Random(42)
        for i in range(500):
            r,*_=play(new_shoe(6,rng))
            self.assertTrue(-8<=r<=8)
    def test_estimate(self):
        rng=random.Random(42)
        shoe=new_shoe(6,rng)
        original=shoe.copy()
        self.assertAlmostEqual(sum(estimate(shoe,100,rng).values()),1)
        self.assertEqual(shoe,original)
    def test_manual_hit_stand(self):
        g=Round([10,10,5,6,6,10])
        self.assertEqual(len(g.dealer),1)
        g.act('hit')
        self.assertEqual(value(g.hands[0])[0],21)
        self.assertTrue(g.done)
        self.assertEqual(g.result,1)
    def test_double_dealer_blackjack(self):
        g=Round([10,9,6,1,5])
        g.act('double')
        self.assertEqual(g.result,-2)
    def test_split_aces(self):
        g=Round([10,10,9,8,1,7,1])
        g.act('split')
        self.assertTrue(g.done)
        self.assertEqual(len(g.hands),2)
        self.assertEqual([len(h) for h in g.hands],[2,2])
    def test_natural_push(self):
        g=Round([10,10,1,1])
        self.assertTrue(g.done)
        self.assertEqual(g.result,0)
    def test_illegal(self):
        g=Round([10,7,6,5])
        with self.assertRaises(ValueError):
            g.act('split')

if __name__=='__main__':
    unittest.main()
