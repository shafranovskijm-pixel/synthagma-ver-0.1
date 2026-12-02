SELECT fixture.assert_true('27 authenticated self INSERT rejected despite own INSERT RLS policy',(SELECT count(*)=0 FROM public.enrollments));
