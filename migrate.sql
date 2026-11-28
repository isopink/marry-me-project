-- ============================================================================
-- 기존 my-data-export.json (2026-11-15 ~ 11-17 + settings) 이전용 SQL
-- 사용법:
--   1) 앱에서 먼저 첫 계정(나)을 가입합니다.
--   2) 아래 '내이름' 부분을 가입한 이름으로 바꾸거나, 가장 먼저 가입한 첫 계정에 자동 적용하려면 그대로 실행합니다.
--   3) Supabase SQL Editor에 붙여넣고 Run 합니다.
--   (웹에서 간편하게 하려면 배포된 /migrate.html 페이지를 이용해도 됩니다.)
-- ============================================================================

DO $$
DECLARE
  v_member_id uuid;
BEGIN
  -- 가장 먼저 생성된 멤버(첫 계정) 선택
  SELECT id INTO v_member_id FROM public.members ORDER BY created_at ASC LIMIT 1;
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION '먼저 앱에서 첫 계정을 가입해 주세요.';
  END IF;

  UPDATE public.members
  SET
    start_date = DATE '2026-11-15',
    start_weight = 95,
    goal_weight = 80,
    settings = '{
      "foods": [
        {"c":31,"f":1,"id":"rice","kcal":145,"name":"집 밥","p":3.3,"unit":"100g"},
        {"c":65,"f":2,"id":"hetbahn","kcal":305,"name":"햇반","p":7,"unit":"210g"},
        {"c":0.9,"f":1.5,"id":"chicken","kcal":136,"name":"닭가슴살","p":29.3,"unit":"1팩"},
        {"c":0.4,"f":4.8,"id":"egg","kcal":72,"name":"계란","p":6.3,"unit":"1개"},
        {"c":5,"f":1.9,"id":"umvbx3jcs1kgwu","kcal":61,"name":"요거트","p":6,"unit":"1컵 (90g)"},
        {"c":27,"f":0.4,"id":"banana","kcal":107,"name":"바나나","p":1.3,"unit":"1개"},
        {"c":1,"f":1.9,"id":"shake","kcal":103,"name":"마이프로틴","p":21,"unit":"1스쿱 (25g)"},
        {"c":2.2,"f":5,"id":"almond","kcal":58,"name":"아몬드","p":2.1,"unit":"10g"},
        {"c":2.5,"f":0.3,"id":"kimchi","kcal":18,"name":"김치","p":1,"unit":"50g"}
      ],
      "targets": {
        "rest": {"c":90,"f":55,"kcal":1500,"p":160},
        "train": {"c":180,"f":60,"kcal":1900,"p":160}
      },
      "tdee": {"rest":2040,"train":2600}
    }'::jsonb
  WHERE id = v_member_id;

  INSERT INTO public.day_logs (member_id, date, day_type, items, totals)
  VALUES
    (
      v_member_id,
      DATE '2026-11-15',
      'rest',
      '[
        {"c":8.8,"f":4,"id":"mwhdg44gkk8w1","kcal":328,"label":"400g","meal":"l","name":"문어 숙회","p":59.6,"q":1},
        {"c":65.1,"f":2.1,"id":"mwi1fiak47x1c","kcal":304.5,"label":"1공기 (210g)","meal":"s","name":"집 밥","p":6.9,"q":1},
        {"c":60,"f":30,"id":"mwi1font5d3aw","kcal":650,"label":"1인분","meal":"s","name":"얼큰순대국밥","p":30,"q":1}
      ]'::jsonb,
      '{"c":133.9,"f":36.1,"kcal":1282.5,"p":96.5}'::jsonb
    ),
    (
      v_member_id,
      DATE '2026-11-16',
      'rest',
      '[
        {"c":29.4,"f":2,"id":"mwimav9mdtn11","kcal":160,"label":"2조각 (60g)","meal":"b","name":"식빵","p":5.4,"q":1},
        {"c":12.5,"f":0,"id":"mwimav9max3bk","kcal":50,"label":"1조각 (20g)","meal":"b","name":"딸기잼","p":0.1,"q":1},
        {"c":27,"f":12.5,"id":"mwimbmwuzlxnb","kcal":225,"label":"5개","meal":"b","name":"빈츠","p":3,"q":1},
        {"c":6.6,"f":3,"id":"mwimbmwuu066i","kcal":246,"label":"300g","meal":"b","name":"문어 숙회","p":44.7,"q":1},
        {"c":12,"f":0.3,"id":"mwimbmwuq46ey","kcal":60,"label":"1인분","meal":"b","name":"초장","p":1,"q":1},
        {"c":0.9,"f":1.5,"id":"mwiwwwmzs7ewq","kcal":136,"label":"1팩 × 1","meal":"d","name":"닭가슴살","p":29.3,"q":1},
        {"c":0.8,"f":9.6,"id":"mwjendqnf8mky","kcal":144,"label":"1개 × 2","meal":"b","name":"계란","p":12.6,"q":2},
        {"c":1.4,"f":2.3,"id":"mwjengo3l5xlg","kcal":204,"label":"1팩 × 1.5","meal":"b","name":"닭가슴살","p":44,"q":1.5}
      ]'::jsonb,
      '{"c":90.6,"f":31.2,"kcal":1225,"p":140.1}'::jsonb
    ),
    (
      v_member_id,
      DATE '2026-11-17',
      'rest',
      '[
        {"c":65.1,"f":2.1,"id":"mwk0cm54m0413","kcal":304.5,"label":"210g","meal":"b","name":"집 밥","p":6.9,"q":1},
        {"c":0.8,"f":9.6,"id":"mwk0cm54qn13a","kcal":144,"label":"2개","meal":"b","name":"계란","p":12.6,"q":1},
        {"c":0,"f":13.6,"id":"mwk0cm54vrkpj","kcal":120,"label":"1스푼 (13g)","meal":"b","name":"참기름","p":0,"q":1},
        {"c":0.9,"f":0,"id":"mwk0cm543ppuo","kcal":10,"label":"1스푼 (18g)","meal":"b","name":"간장","p":1.3,"q":1},
        {"c":1.2,"f":2.5,"id":"mwk0cm54x8n0y","kcal":29,"label":"조금 (5g)","meal":"b","name":"깨","p":0.9,"q":1},
        {"c":27,"f":12,"id":"mwkjpjg52t8do","kcal":230,"label":"1개","meal":"s","name":"말차붕어싸만코","p":3,"q":1},
        {"c":12,"f":1,"id":"mwkjqj3xu78s7","kcal":80,"label":"2개","meal":"d","name":"빨간오뎅","p":6,"q":1},
        {"c":2.5,"f":0,"id":"mwkjqj3x5v9gz","kcal":10,"label":"1개","meal":"d","name":"곤약꼬치","p":0.2,"q":1},
        {"c":8,"f":1,"id":"mwkjqj3xqxvgv","kcal":80,"label":"2개","meal":"d","name":"일반오뎅","p":6,"q":1}
      ]'::jsonb,
      '{"c":117.5,"f":41.8,"kcal":1007.5,"p":36.9}'::jsonb
    )
  ON CONFLICT (member_id, date) DO UPDATE SET
    day_type = EXCLUDED.day_type,
    items = EXCLUDED.items,
    totals = EXCLUDED.totals,
    updated_at = now();
END $$;
