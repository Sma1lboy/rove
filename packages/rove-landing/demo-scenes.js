window.RoveDemoScenes = {
  order: ['dispatch', 'preview', 'swap', 'machines', 'inbox', 'mods', 'look', 'routine', 'split'],
  scenes: {
      dispatch: async function (k) {
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'a', title: 'Wishlist', status: 'idle' });
        k.row({ id: 'x', title: 'Flaky cart test', status: 'done' });
        k.select('a');
        k.pane({ id: 'a', label: 'claude' });
        await k.w(600);
        await k.type('a', 'Add a wishlist: save items from the product page, list them at /wishlist. Split the work.');
        k.status('a', 'work');
        await k.think('a', 900, 'Reading the codebase…');
        k.line('a', '<b>Read</b>(src/api/routes.ts)', 'is-tool');
        k.line('a', 'Read 142 lines', 'is-out');
        await k.w(300);
        k.line('a', '<b>Read</b>(web/pages/product.tsx)', 'is-tool');
        k.line('a', 'Read 88 lines', 'is-out');
        await k.w(300);
        await k.say('a', "The API and the page don't share files. I'll hand out both and wire them together.");
        await k.w(400);
        k.line('a', '<b>rove api add</b> --title wishlist-api --command claude', 'is-tool');
        await k.w(260);
        k.row({ id: 'b', title: 'wishlist-api', tag: 'claude', status: 'work', child: true, after: 'a' });
        await k.w(450);
        k.line('a', '<b>rove api add</b> --title wishlist-ui --command codex', 'is-tool');
        await k.w(260);
        k.row({ id: 'c', title: 'wishlist-ui', tag: 'codex', status: 'work', child: true, after: 'b' });
        await k.think('a', 1100, 'Waiting for two reports…');

        k.pane({ id: 'b', label: 'claude', where: 'wishlist-api' });
        k.pane({ id: 'c', label: 'codex', where: 'wishlist-ui' });
        k.show(['b', 'c']);
        k.line('b', 'Add GET, POST and DELETE /api/wishlist on a new wishlist table.', 'is-prompt');
        k.line('c', 'Build the /wishlist page and a save button on the product page.', 'is-prompt');
        var sb = k.spin('b'), sc = k.spin('c');
        await k.w(900);
        sb(); k.line('b', '<b>Bash</b>(bun run db:generate wishlist)', 'is-tool');
        k.line('b', 'created migrations/0014_wishlist.sql', 'is-out');
        sb = k.spin('b');
        await k.w(450);
        sc(); k.line('c', '<b>Edited</b> web/pages/wishlist.tsx (+38 -0)', 'is-tool');
        k.line('c', '+  const { data: items } = useQuery(["wishlist"], fetchWishlist)', 'is-add');
        await k.w(300);
        k.line('c', '+  return &lt;ProductGrid items={items} /&gt;', 'is-add');
        sc = k.spin('c');
        await k.w(450);
        sb(); k.line('b', '<b>Write</b>(src/api/wishlist.ts)', 'is-tool');
        k.line('b', "+  app.get('/api/wishlist', auth, list)", 'is-add');
        await k.w(250);
        k.line('b', "+  app.post('/api/wishlist', auth, add)", 'is-add');
        await k.w(250);
        sc(); k.line('c', '<b>Edited</b> web/pages/product.tsx (+4 -1)', 'is-tool');
        k.line('c', '+  &lt;SaveButton productId={product.id} /&gt;', 'is-add');
        sc = k.spin('c');
        k.line('b', "+  app.delete('/api/wishlist/:id', auth, remove)", 'is-add');
        sb = k.spin('b');
        await k.w(800);
        sc(); k.line('c', '<b>Ran</b> bun run typecheck', 'is-tool');
        k.line('c', 'no errors', 'is-out');
        await k.w(350);
        sb(); k.line('b', '<b>Bash</b>(bun test src/api/wishlist)', 'is-tool');
        k.line('b', '9 pass, 0 fail', 'is-out');
        await k.w(350);
        await k.say('c', 'The page and the save button are in.');
        k.status('c', 'done'); k.inbox(1);
        await k.say('b', 'Three routes are in and tested.');
        k.status('b', 'done'); k.inbox(2);
        await k.w(1100);

        k.show(['a']);
        k.line('a', '<b>wishlist-api</b> (claude) reported: 3 routes, 9 tests, +84 −0', 'is-report');
        await k.w(450);
        k.line('a', '<b>wishlist-ui</b> (codex) reported: page and save button, +42 −1', 'is-report');
        await k.think('a', 900, 'Wiring the page to the API…');
        k.line('a', '<b>Update</b>(web/lib/api.ts)', 'is-tool');
        await k.burst('a', [["+  export const fetchWishlist = () => get('/api/wishlist')", 'is-add']]);
        await k.w(300);
        k.line('a', '<b>Bash</b>(bun test)', 'is-tool');
        k.line('a', '231 pass, 0 fail', 'is-out');
        await k.w(300);
        await k.say('a', 'Both parts are merged into this branch and the page loads saved items.');
        k.status('a', 'done');
        await k.w(2400);
      },

      swap: async function (k) {
        k.usage('Claude', 93); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'a', title: 'Refund flow', status: 'work' });
        k.row({ id: 'x', title: 'Flaky cart test', status: 'done' });
        k.select('a');
        k.pane({ id: 'a', label: 'claude' });
        k.line('a', 'Add partial refunds: API route, ledger entry, email.', 'is-prompt');
        await k.w(500);
        k.line('a', '<b>Update</b>(src/refund/route.ts)', 'is-tool');
        await k.burst('a', [['+  if (amount > order.paid) throw new RefundTooLarge()', 'is-add']]);
        k.usage('Claude', 96);
        await k.w(400);
        await k.say('a', 'Route is done. Next: the ledger entry.');
        k.usage('Claude', 99);
        await k.think('a', 900);
        k.line('a', '<b>Update</b>(src/ledger.ts)', 'is-tool');
        await k.w(450);
        k.usage('Claude', 100, 'limit');
        k.line('a', 'Usage limit reached. Resets at 14:00.', 'is-warn');
        k.status('a', 'wait'); k.inbox(1);
        await k.w(1900);
        k.line('a', 'Switch agent → <b>Codex</b>', 'is-menu');
        await k.w(900);
        k.paneHead('a', { label: 'codex' });
        k.status('a', 'work'); k.inbox(0);
        await k.think('a', 1100, 'Reading previous transcript…');
        k.line('a', 'Read 38 messages: route done, ledger interrupted', 'is-dim');
        await k.w(250);
        await k.say('a', 'Picking up at the ledger entry on the same branch.');
        k.usage('Codex', 11);
        await k.w(350);
        k.line('a', '<b>Update</b>(src/ledger.ts)', 'is-tool');
        await k.burst('a', [['+  ledger.add({ kind: "refund", orderId, amount })', 'is-add']]);
        await k.think('a', 700);
        k.line('a', '<b>Update</b>(src/email/refund.ts)', 'is-tool');
        k.usage('Codex', 14);
        await k.w(500);
        await k.say('a', 'Ledger entry and email are in. Partial refunds complete.');
        k.status('a', 'done');
        await k.w(2400);
      },

      machines: async function (k) {
        var MACHINES = [['This Mac', 'here'], ['mac-mini', 'online'], ['gpu-box', 'online'], ['E2B sandbox', 'new sandbox']];
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'x', title: 'Refund flow', status: 'done' });
        k.row({ id: 'y', title: 'Flaky cart test', tag: 'mac-mini', status: 'work' });
        k.group('ml-pipeline');
        k.row({ id: 'z', title: 'Nightly eval', icon: 'codex', tag: 'gpu-box', status: 'work' });
        k.select('x');
        k.pane({ id: 'a', label: 'claude', where: 'new task', machine: 'This Mac' });
        await k.w(500);
        await k.pick('a', MACHINES, 2);
        k.paneHead('a', { label: 'claude', where: 'new task', machine: 'gpu-box', remote: true });
        await k.w(500);
        await k.type('a', 'Train the ranking model on the new data and report the score.');
        k.row({ id: 'a', title: 'Ranking model', tag: 'gpu-box', status: 'work', flash: true, after: 'z' });
        k.select('a');
        k.paneHead('a', { label: 'claude', where: 'ssh', machine: 'gpu-box', remote: true });
        await k.think('a', 800, 'Connecting to gpu-box…');
        k.line('a', '<b>Bash</b>(python train.py --data data/2026-11)', 'is-tool');
        await k.w(400);
        k.line('a', 'epoch 1/3  loss 0.412', 'is-out');
        await k.w(450);
        k.line('a', 'epoch 2/3  loss 0.287', 'is-out');
        k.status('y', 'done'); k.inbox(1);
        await k.w(450);
        k.line('a', 'epoch 3/3  loss 0.231', 'is-out');
        await k.think('a', 600, 'Scoring…');
        await k.say('a', 'Done on gpu-box. NDCG@10 improved from 0.61 to 0.66.');
        k.status('a', 'done'); k.inbox(2);
        await k.w(1400);

        k.pane({ id: 'b', label: 'claude', where: 'new task', machine: 'This Mac' });
        k.show(['b']);
        await k.w(500);
        await k.pick('b', MACHINES, 3);
        k.paneHead('b', { label: 'claude', where: 'new task', machine: 'E2B sandbox', remote: true });
        await k.w(500);
        await k.type('b', 'Run the whole end-to-end suite somewhere clean and tell me what fails.');
        k.row({ id: 'b', title: 'E2E suite', tag: 'E2B sandbox', status: 'work', flash: true, after: 'y' });
        k.show(['b']);
        k.paneHead('b', { label: 'claude', where: 'sandbox', machine: 'E2B sandbox', remote: true });
        await k.think('b', 900, 'Starting a sandbox…');
        k.line('b', 'Sandbox ready: Ubuntu 24.04, repo cloned at this branch', 'is-dim');
        await k.w(300);
        k.line('b', '<b>Bash</b>(bun install &amp;&amp; bunx playwright test)', 'is-tool');
        await k.w(400);
        k.line('b', 'Running 48 tests using 4 workers', 'is-out');
        await k.w(600);
        k.line('b', '47 passed, 1 failed (1.2m)', 'is-out');
        await k.think('b', 700);
        await k.say('b', 'One failure: checkout.spec.ts times out on the tax step. Nothing ran on this Mac.');
        k.status('b', 'done'); k.inbox(3);
        await k.w(2400);
      },

      inbox: async function (k) {
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'x', title: 'Refund flow', status: 'done' });
        k.panel({ cls: 'd-phone', id: 'dChat', title: 'Muse', sub: 'on your phone' });
        await k.w(700);
        k.put('dChat', 'Every morning, look on Facebook Marketplace for a used Mac mini near San Jose. Tell Rove when a price drops.', 'd-msg is-me');
        await k.w(1300);
        k.put('dChat', 'Searching Facebook Marketplace…', 'd-msg is-note');
        await k.w(1300);
        k.put('dChat', '<b>Mac mini M4 · 16 GB</b><span>$380 <s>$420</s> · San Jose · 3 photos</span>', 'd-msg is-card');
        await k.w(1000);
        k.put('dChat', 'The price dropped $40. I sent it to Rove.', 'd-msg');
        await k.w(600);
        k.group('External messages');
        k.row({ id: 'm', title: 'Muse · Mac mini $380', status: 'work', flash: true });
        k.inbox(1);
        k.select('m');
        await k.w(700);
        k.pane({ id: 'm', label: 'claude', where: 'from Muse' });
        k.line('m', 'Mac mini M4, 16 GB, $380 (was $420), San Jose. Link and 3 photos attached.', 'is-prompt');
        await k.think('m', 900);
        k.line('m', '<b>Read</b>(attachments/mac-mini-1.jpg)', 'is-tool');
        k.line('m', '<b>Read</b>(notes/mac-mini-prices.md)', 'is-tool');
        k.line('m', 'lowest so far   $410 · Nov 28', 'is-out');
        await k.think('m', 1000);
        await k.say('m', 'This is $30 under the lowest price in your notes, and the photos show the original box. I added it to the notes and drafted a message to the seller.');
        k.status('m', 'done');
        await k.w(2600);
      },

      mods: async function (k) {
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'a', title: 'GitHub Flow mod', status: 'idle' });
        k.select('a');
        k.pane({ id: 'a', label: 'claude' });
        await k.w(500);
        await k.type('a', 'Turn our GitHub issue and PR workflow into a mod.');
        k.status('a', 'work');
        await k.think('a', 900);
        await k.burst('a', [
          ['<b>Write</b>(github-flow/rove-plugin.toml)', 'is-tool'],
          ['<b>Write</b>(github-flow/mod.mjs)', 'is-tool'],
          ['<b>Write</b>(github-flow/dispatch.sh)', 'is-tool'],
        ]);
        await k.think('a', 1000, 'Installing…');
        k.nav('GitHub Flow');
        await k.w(500);
        k.panel({ cls: 'd-board', id: 'dBoard', title: 'GitHub Flow', sub: 'storefront' });
        k.put('dBoard', '<h6>Issue · to dispatch</h6><div id="dCol0"></div>', 'd-col');
        k.put('dBoard', '<h6>PR · needs work</h6><div id="dCol1"></div>', 'd-col');
        k.put('dBoard', '<h6>PR · ready to merge</h6><div id="dCol2"></div>', 'd-col');
        var cards = [
          [0, 'Wishlist shows stale prices', '#231', '', '<em>Dispatch</em>'],
          [1, 'Clamp coupon percentages', '#228', '<i class="is-bad">checks failing</i>', ''],
          [2, 'Refund flow', '#226', '<i class="is-ok">checks passing</i>', ''],
          [0, 'Search ignores accents', '#233', '', '<em>Dispatch</em>'],
          [2, 'Bump 3 dependencies', '#412', '<i class="is-ok">checks passing</i>', ''],
        ];
        for (var i = 0; i < cards.length; i++) {
          var c = cards[i];
          k.put('dCol' + c[0], '<b>' + c[1] + '</b><span><i>' + c[2] + '</i>' + c[3] + '</span>' + c[4], 'd-card');
          await k.w(320);
        }
        await k.say('a', 'GitHub Flow is in the sidebar. The terminal and the browser show the same board.');
        k.status('a', 'done'); k.inbox(1);
        await k.w(2600);
      },

      look: async function (k) {
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'a', title: 'Wishlist', status: 'idle' });
        k.row({ id: 'y', title: 'Coupons', status: 'wait' });
        k.row({ id: 'x', title: 'Refund flow', status: 'done' });
        k.select('a');
        k.pane({ id: 'a', label: 'claude' });
        await k.w(500);
        await k.type('a', 'Make Rove look like an old newspaper.');
        k.status('a', 'work');
        await k.think('a', 1000, 'Writing the appearance package…');
        await k.burst('a', [
          ['<b>Write</b>(looks/broadsheet/theme.json)', 'is-tool'],
          ['<b>Write</b>(looks/broadsheet/components/Masthead.tsx)', 'is-tool'],
          ['<b>Write</b>(looks/broadsheet/components/Row.tsx)', 'is-tool'],
          ['<b>Write</b>(looks/broadsheet/components/Headline.tsx)', 'is-tool'],
          ['<b>Write</b>(looks/broadsheet/components/Press.tsx)', 'is-tool'],
        ]);
        await k.w(400);
        k.line('a', '<b>Bash</b>(rove theme add ~/.config/rove/looks/broadsheet --use)', 'is-tool');
        k.line('a', 'installed theme package "broadsheet" (active)', 'is-out');
        await k.w(700);
        k.look('broadsheet');
        await k.w(2200);
        await k.say('a', 'Rove redrew itself: a masthead, index lines for sessions, a headline, and a stop-press column. Nobody pressed refresh.');
        await k.w(2400);
        await k.type('a', 'Switch it back.');
        await k.think('a', 600);
        k.line('a', '<b>Bash</b>(rove theme use claude)', 'is-tool');
        await k.w(500);
        k.look('');
        await k.say('a', 'Back to the default look.');
        k.status('a', 'done');
        await k.w(2200);
      },

      routine: async function (k) {
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'x', title: 'Refund flow', status: 'done' });
        k.group('ml-pipeline');
        k.row({ id: 'z', title: 'Nightly eval', icon: 'codex', tag: 'gpu-box', status: 'done' });
        k.list({ title: 'Routines', clock: '08:59', rows: [
          { name: 'Dependency check', when: 'every day 09:00', on: 'claude', state: 'in 1 min' },
          { name: 'Nightly eval', when: 'every day 02:00', on: 'codex · gpu-box', state: 'ran 02:00' },
          { name: 'Weekly changelog', when: 'Mondays 10:00', on: 'gemini', state: 'in 3 days' },
        ] });
        await k.w(1600);
        k.clock('09:00');
        k.item(0, 'running', 'is-run');
        await k.w(500);
        k.row({ id: 'a', title: 'Dependency check', status: 'work', flash: true, after: 'x' });
        k.select('a');
        await k.w(600);
        k.pane({ id: 'a', label: 'claude', where: 'routine · 09:00' });
        k.line('a', 'Check for outdated dependencies and open a pull request for the safe ones.', 'is-prompt');
        await k.think('a', 900);
        k.line('a', '<b>Bash</b>(bun outdated)', 'is-tool');
        await k.burst('a', [
          ['zod        3.23.8 → 3.24.1', 'is-out'],
          ['hono       4.6.3  → 4.6.12', 'is-out'],
          ['vitest     2.1.2  → 2.1.8', 'is-out'],
        ]);
        await k.think('a', 1100, 'Running the tests…');
        k.line('a', '<b>Bash</b>(bun test)', 'is-tool');
        k.line('a', '212 pass, 0 fail', 'is-out');
        await k.w(400);
        await k.say('a', 'Opened PR #412 (bump 3 dependencies). 212 tests pass.');
        k.status('a', 'done'); k.inbox(1);
        k.item(0, 'ran 09:00', 'is-ok');
        await k.w(2400);
      },

      preview: async function (k) {
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'a', title: 'Orders dashboard', status: 'idle' });
        k.row({ id: 'x', title: 'Wishlist', status: 'done' });
        k.select('a');
        k.pane({ id: 'a', label: 'claude' });
        await k.w(500);
        await k.type('a', 'Build an orders dashboard: revenue so far today, orders by hour, top products, and a board of open orders.');
        k.status('a', 'work');
        await k.think('a', 700);
        k.line('a', '<b>Bash</b>(bun run dev)', 'is-tool');
        k.line('a', 'ready on http://localhost:5173', 'is-out');
        await k.w(500);
        k.web('localhost:5173/dashboard');
        await k.w(900);
        k.line('a', '<b>Write</b>(web/dashboard.html)', 'is-tool');
        k.line('a', '+  &lt;h1&gt;Storefront&lt;/h1&gt;', 'is-add');
        k.page('<h4>Storefront</h4><p>Today, so far</p>', 'is-top');
        var stats = [
          ['Revenue', '$12,480', '+18%', 'is-rev', '<svg viewBox="0 0 100 30" preserveAspectRatio="none"><path d="M0 24 12 21 24 23 36 15 48 17 60 10 72 12 84 5 100 3V30H0Z"/><path d="M0 24 12 21 24 23 36 15 48 17 60 10 72 12 84 5 100 3"/></svg>'],
          ['Orders', '312', '+9%', '', ''],
          ['Conversion', '3.4%', '−0.2', 'is-down', ''],
        ];
        for (var i = 0; i < stats.length; i++) {
          var s = stats[i];
          k.line('a', '+  &lt;Stat label="' + s[0] + '" value="' + s[1] + '" /&gt;', 'is-add');
          k.page('<span>' + s[0] + '</span><b>' + s[1] + '</b><em>' + s[2] + '</em>' + s[4], 'is-stat ' + s[3]);
          await k.w(450);
        }
        await k.think('a', 800);
        k.line('a', '<b>Update</b>(web/dashboard.html)', 'is-tool');
        k.line('a', '+  &lt;BarChart data={ordersByHour} /&gt;', 'is-add');
        k.page('<h5>Orders by hour</h5><div class="d-bars">' + [22, 30, 26, 44, 58, 52, 70, 64, 82, 100, 76, 48].map(function (h) {
          return '<i' + (h === 100 ? ' class="is-on"' : '') + ' style="--h:' + h + '%"></i>';
        }).join('') + '</div>', 'is-chart');
        await k.w(600);
        k.line('a', '+  &lt;TopProducts limit={4} /&gt;', 'is-add');
        k.page('<h5>Top products</h5>' + [['Linen shirt', 84], ['Canvas tote', 61], ['Sun hat', 47], ['Beach towel', 29]].map(function (p) {
          return '<p><b>' + p[0] + '</b><span>' + p[1] + '</span><i style="--w:' + Math.round(p[1] / .84) + '%"></i></p>';
        }).join(''), 'is-prods');
        await k.think('a', 800);
        k.line('a', '<b>Update</b>(web/dashboard.html)', 'is-tool');
        k.line('a', '+  &lt;Board columns={["New", "Packing", "Shipped"]} /&gt;', 'is-add');
        k.page('<h5>Open orders</h5><div class="d-cols"><div><h6>New</h6></div><div><h6>Packing</h6></div><div><h6>Shipped</h6></div></div>', 'is-board');
        var order = function (col, id, what, price) {
          k.page('<b>#' + id + '</b><em>' + price + '</em><span>' + what + '</span>', 'd-ord', '.d-cols>div:nth-child(' + col + ')');
        };
        var orders = [[3, 1042, 'Linen shirt ×2', '$78'], [2, 1044, 'Sun hat ×3', '$57'], [1, 1047, 'Canvas tote ×2', '$48'], [3, 1041, 'Canvas tote', '$24'], [2, 1045, 'Linen shirt', '$39'], [1, 1046, 'Beach towel', '$22'], [3, 1040, 'Sun hat ×2', '$38'], [2, 1043, 'Beach towel ×2', '$44']];
        for (var j = 0; j < orders.length; j++) { order.apply(null, orders[j]); await k.w(260); }
        await k.think('a', 900, 'Styling…');
        k.line('a', '<b>Write</b>(web/dashboard.css)', 'is-tool');
        k.line('a', 'Wrote 96 lines', 'is-out');
        k.pageStyle();
        await k.w(1400);
        order(1, 1048, 'Sun hat', '$19');
        await k.say('a', 'The dashboard is up at localhost:5173/dashboard.');
        k.status('a', 'done'); k.inbox(1);
        await k.w(2600);
      },

      split: async function (k) {
        k.usage('Claude', 42); k.usage('Codex', 8);
        k.group('storefront');
        k.row({ id: 'a', title: 'Coupon limits', status: 'work' });
        k.row({ id: 'x', title: 'Flaky cart test', status: 'done' });
        k.select('a');
        k.pane({ id: 'a', label: 'claude' });
        k.line('a', 'A coupon above 100% makes the total negative. Clamp it.', 'is-prompt');
        await k.think('a', 700);
        k.line('a', '<b>Update</b>(src/cart.ts)', 'is-tool');
        await k.burst('a', [
          ['-  return total - total * (percent / 100)', 'is-del'],
          ['+  const p = Math.min(100, Math.max(0, percent))', 'is-add'],
          ['+  return total - total * (p / 100)', 'is-add'],
        ]);
        await k.w(300);
        await k.say('a', 'Clamped to 0..100. Not tested yet.');
        await k.w(700);
        k.pane({ id: 'b', label: 'codex' });
        await k.w(600);
        await k.type('b', 'Review the uncommitted change. Bugs only.');
        await k.think('b', 600);
        k.line('b', '<b>Ran</b> git diff HEAD -- src/cart.ts', 'is-tool');
        k.line('b', '1 file changed, 2 insertions(+), 1 deletion(-)', 'is-out');
        await k.think('b', 900, 'Reviewing…');
        await k.say('b', 'NaN slips through: Math.max(0, NaN) is NaN.');
        await k.w(500);
        await k.say('b', "Discounted total isn't rounded to whole cents.");
        await k.think('a', 1000);
        k.line('a', '<b>Update</b>(src/cart.ts)', 'is-tool');
        await k.burst('a', [
          ['+  if (!Number.isFinite(percent)) return total', 'is-add'],
          ['+  return Math.round(total - total * (p / 100))', 'is-add'],
        ]);
        await k.w(300);
        await k.say('a', 'Fixed non-finite input and rounded to cents.');
        k.status('a', 'done');
        await k.w(2400);
      },
  },
};
