# fix.py: Helium's rewrite (helium/page-new.html) corrected against the facts -> gaps.long.body.html, the longer text behind the page.
import re
s=open('helium/page-new.html',encoding='utf8').read()
E=[
("Why the model makes mistakes, and how training pairs explain them","His mistakes, and the training pairs behind them"),
("missing lessons, or too few pairs. Below each is what he already learned well.","missing lessons, or too few pairs. The last table shows what he learned well."),
("so they praise it without mentioning price. Only 11 pairs do.","so they praise the icicle and never mention its price. Only 11 pairs teach the price."),
("He heard &quot;close is good.&quot; Average in 47 tries: 42 HP lost, 4 dealt.","He may have heard &quot;close is good.&quot; On average over 47 tries he lost 42 HP and dealt 4."),
("Louis transforms at 150 HP+","Louis transforms at 150 HP or more"),
("Runs away, 20 to 120 behind","Runs away with 20 to 120 of room left behind him"),
("<td>Shoots close, 20 to 40 away</td>","<td>Shoots from very close, 20 to 40 away</td>"),
("<td>Landing dash at calm enemy</td>","<td>Dashes at a calm enemy 120 or more away when landing</td>"),
("<td>Blocks enemy on floor</td>","<td>Blocks an enemy on the floor, nothing coming</td>"),
("<td>Attacks or runs off camera</td>","<td>Attacks or runs away with the enemy off camera</td>"),
("Cause found (part 9).","Likely cause found (part 9)."),
("Behaviour stage. Happens as often far as near.","Goes to the behaviour stage. He does it as often from far as from near."),
("8 pairs. Behaviour stage.","8 pairs last time, 10 in the draft. Goes to the behaviour stage."),
("5 pairs. Behaviour stage.","5 pairs. Goes to the behaviour stage."),
("No block, broken guard","No block with a broken guard"),("No block vs run attack","No block against a run attack"),
("No shot into enemy John's field","No shot into the field of an enemy John"),("No weak punch, falling enemy","No weak punch at a falling enemy"),
("No punch from 120+","No punch from 120 or more"),
("Run/dash attack from 300+","Run or dash attack from 300 or more"),
("Firen's explosion vs HP: spread out, learned","Firen's explosion and his HP: spread out, learned"),
("Firen's explosion vs MP: gap, fails there","Firen's explosion and his MP: a gap, and he fails there"),
("Running away near the wall: gap, fails there","Running away near the wall: a gap, and he fails there"),
("I also checked every other priced move against last training, so spreading these pairs did not quietly take pairs from them.","I also compared every other move that costs MP with the last training, so spreading these didn't quietly take pairs from them. Two lost a little: Davis's dragon punch (8 pairs to 6) and Dennis's third energy ball (2 to 1)."),
("That was a new draft with a fault.","They were a new draft with a fault in it."),
("we do not need every value—just no big holes.","we don't need every value. We only need no big holes."),
("<th>Pairs</th>\n</tr>\n<tr><td>Can't pay</td>","<th>Examples</th>\n</tr>\n<tr><td>Can't pay</td>"),
("One per ~50 step, 0 to 325","0 to 325, in steps of about 50"),
("<p>That is about 14 pairs for one move. Both sides","<p>That is about 15 pairs for one move, because each pair gives one example on each side. Both sides"),
("vs 15 of 296 when closer than 100","against 15 of 296 when it is closer than 100"),
("One line in what he is told—saying the enemy is off camera—makes him run away, even when nothing is coming.","One line in what he is told says that the enemy is off camera. It makes him run away more, even when nothing is coming."),
("Dennis is right, off screen.","Dennis is off to the right."),
("Wall pairs already do that—off camera, he runs least near the wall and most with room:","The wall pairs already teach that. And off camera he runs least near the wall, and most when he has room:"),
("I recommend lowering running away off camera at any distance, only when nothing is coming. On camera, it stays free.","I recommend lowering running away off camera at any distance, only when nothing is coming. The draft is made that way now, together with fewer attacks and more closing in off camera. If you say no, I change it. On camera, running away stays as free as it is."),
("<b>Nothing replaces the 36 landing-dash pairs yet.</b> Both the old set and my replacement wait for the behaviour stage.","The 36 pairs that taught him the landing dash are out of the draft, and <b>nothing replaces them yet</b>. That set and my replacement both wait for the behaviour stage."),
("From 120+ vs calm enemy: 144 of 149.","At a calm enemy 120 or more away: 144 of 149."),
("I cut the 36 and drafted 20 pairs calling the dash wrong when it lands short.","I took the 36 out and drafted 20 pairs that call the dash wrong when it lands short of him."),
("(42 HP lost in 25 cases)","(42 HP lost on average, only 25 cases)"),
("In the 1.5 seconds after dashing from 120+,","In the 1.5 seconds after dashing from 120 or more,"),
("Lost after dashing from 120+","Lost after dashing from 120 or more"),
("<b>Nothing he sees causes the block. It is simply what is left over.</b>","<b>I found no single thing he sees that causes the block. Most likely, block is simply what is left over.</b>"),
("If a fact caused it, the block would stop.\n</p>","If a fact caused it, the block would stop. It mostly didn't:\n</p>"),
("Before December 12, models blocked there in 0 of 11,255 questions. After 756 pairs praising block, the December 12 model hit 59%. The current model: 35%. Our own balls in play make it worse (62% vs 31%), and that part is already in the draft.","The models before December 12 blocked there in 0 of 11,255 questions. The December 12 model, trained with 756 pairs praising block, did it in 59%. The current model: 35%. It's worse with our own balls in play (62%, against 31% without). Pairs for that part are already in the draft."),
("He learned not to block again there (0 of 1,182).","You're right, another block does nothing there, and he learned that (0 of 1,182)."),
("On December 26 you noted Woody's arc is not a ball. Reviewers","On December 26 you noted that Woody's arc isn't a ball and a name shouldn't be false. I suggested &quot;projectile&quot;. Reviewers"),
("it goes in at the behaviour stage.","it goes in at the behaviour stage, before the full data build."),
("Short answers on the energy-shot name, fields off his row, and earlier examples of the same pattern.\n","The name for balls and waves, the field off his row, and earlier cases of pairs shaping a habit.\n"),
("88 pairs pushed flipping up down","88 pairs said &quot;don't flip up&quot;"),("756 pairs pushed block up","756 pairs praised block"),("Block went from 0% to 45% of picks","Block went from 0% to 45% of all his picks"),
("Flute shown good at ~375 MP","The flute was shown as good at about 375 MP"),("Henry played it right at 350","Henry played it the moment he had 350"),
("Ice blast under MP: 16%. After 11 pairs: 2%.","Ice blast without enough MP: 16%. After 11 pairs: 2%."),
("Ice blast, fire ball left out of price pairs","Ice blast and fire ball were left out of the price pairs"),
("<td>Dashes on nearly every landing</td>","<td>Dashes at the enemy on nearly every landing</td>"),
("11. Two things to decide</a>","11. Your decisions</a>"),
]
for a,b in E:
    assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
a=s.index('<section class="panel" id="decide">');b=s.index('<h3>Too few checking pairs');T=s[s.index('<div class="tw">',b):s.index('</table></div>',b)+14]
new='''<section class="panel" id="decide">
<h2>11. Your decisions
</h2>
<p>Five yes-or-no answers. I recommend yes to all of them.
</p>
<h3>1. Spread the pairs for the other moves too?</h3>
<p>You asked for the heal and the transform. I did the same for every move that costs MP. If you say no, the others go back to how they were.
</p>
<h3>2. Take out the 21 &quot;fifth punch&quot; pairs?</h3>
<p>A pair says &quot;this move fails here&quot;. In 26 pairs, he really did that move in the saved game and the enemy got hurt anyway.
</p>
<ul>
<li><b>21 of them:</b> when holding an enemy, a fifth punch is too late, because the hold ends before the throw. That's true, but the punch still hurts. In the next 2 seconds the enemy lost 34 HP after a fifth punch (89 times) and 26 after a throw (only 9 times). He already throws too early, and these say &quot;punch less&quot;. <b>I'd take them out</b> and leave holds to the behaviour stage.
</li>
<li><b>The other 5:</b> don't attack an enemy off camera. Some attacks hurt him anyway, but you ruled no exceptions, because viewers can't see him. <b>I'd keep them.</b>
</li>
</ul>
<h3>3. Move a few John games from training to checking?</h3>
<p>Checking pairs are like exam questions we keep out of the homework. Without them we can't tell if he learned a lesson. These have too few:
</p>
'''+T.replace('Homework pairs','Training pairs').replace('Exam pairs','Checking pairs')+'''
<p>John has only 4 games on the checking side. I'd move a few over before the full data build, so each lesson gets at least 4. No new games needed.
</p>
<h3>4. Lower running away off camera at any distance?</h3>
<p>Part 7 has the clip and the drawings.
</p>
<h3>5. Fix a small bug?</h3>
<p>An enemy shot that has already ended still counts as flying. Our automatic block then blocks nothing: 11 of 241 blocks against balls were like that. It's a small fix in the game code.
</p>
<p class="mine">Reply &quot;go&quot; for all five, or name the ones you want changed.
</p>
</section>
'''
e=s.index('</section>',a)+10;s=s[:a]+new+s[e:].lstrip()
s=s.replace('<tr><td>John\'s heal without MP</td>','<tr><td>John\'s heal without the MP</td>')
assert '—' not in s,re.findall('.{30}—.{30}',s)
open('gaps.long.body.html','w',encoding='utf8',newline='\n').write(s)
old=set(re.findall(r'\d[\d,.]*\d|\d',open('helium/page.html',encoding='utf8').read()));print('numbers not on the old page:',sorted(set(re.findall(r'\d[\d,.]*\d|\d',s))-old))
