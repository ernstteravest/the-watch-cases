-- Step 10: website texts.
-- The sections shown on /beheer/teksten. Each section is a group of website
-- texts (the first part of a text's key, e.g. 'home' for 'home.hero.title').
-- The tables, permissions and publishing rules already exist (step 3, cms.sql);
-- this only adds the list of sections. Safe to run more than once.

insert into public.content_pages (key, label_nl, label_en, sort_order) values
  ('home',         'Homepage',                    'Home page',              10),
  ('collection',   'Collectie',                   'Collection',             20),
  ('product',      'Productpagina''s',            'Product pages',          30),
  ('configurator', 'Ontwerpen (configurator)',    'Configurator',           40),
  ('cart',         'Winkelmand',                  'Cart',                   50),
  ('checkout',     'Afrekenen en bedankpagina',   'Checkout and thank-you', 60),
  ('pages',        'Pagina''s (over ons, privacy, voorwaarden …)', 'Pages', 70),
  ('nav',          'Menu',                        'Menu',                   80),
  ('footer',       'Voettekst',                   'Footer',                 90),
  ('announcement', 'Mededelingenbalk',            'Announcement bar',      100),
  ('meta',         'Zoekmachines (titel en omschrijving)', 'Search engines', 110),
  ('a11y',         'Schermlezers (toegankelijkheid)', 'Screen readers',    120)
on conflict (key) do update
  set label_nl = excluded.label_nl, label_en = excluded.label_en, sort_order = excluded.sort_order;
