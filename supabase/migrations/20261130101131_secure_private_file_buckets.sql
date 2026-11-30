UPDATE storage.buckets SET public = false
WHERE id IN ('calibration-plans', 'certificates');

DROP POLICY IF EXISTS "Plans 1wdzefb_0" ON storage.objects;
CREATE POLICY calibration_plans_read_signed_in ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'calibration-plans' AND (select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS "Plans 1wdzefb_1" ON storage.objects;
CREATE POLICY calibration_plans_insert_editor ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'calibration-plans' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "Plans 1wdzefb_2" ON storage.objects;
CREATE POLICY calibration_plans_update_editor ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'calibration-plans' AND (select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK (bucket_id = 'calibration-plans' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "Plans 1wdzefb_3" ON storage.objects;
CREATE POLICY calibration_plans_delete_editor ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'calibration-plans' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "allow read" ON storage.objects;
CREATE POLICY certificates_read_signed_in ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'certificates' AND (select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS "allow upload" ON storage.objects;
CREATE POLICY certificates_insert_editor ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'certificates' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "allow delete" ON storage.objects;
CREATE POLICY certificates_delete_editor ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'certificates' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "repairdocs read" ON storage.objects;
CREATE POLICY repairdocs_read_signed_in ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'repair-docs' AND (select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS "repairdocs insert" ON storage.objects;
CREATE POLICY repairdocs_insert_editor ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'repair-docs' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "repairdocs update" ON storage.objects;
CREATE POLICY repairdocs_update_editor ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'repair-docs' AND (select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK (bucket_id = 'repair-docs' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "repairdocs delete" ON storage.objects;
CREATE POLICY repairdocs_delete_editor ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'repair-docs' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "swcerts read" ON storage.objects;
CREATE POLICY standard_weight_certs_read_signed_in ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'standard-weight-certs' AND (select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS "swcerts insert" ON storage.objects;
CREATE POLICY standard_weight_certs_insert_editor ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'standard-weight-certs' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "swcerts update" ON storage.objects;
CREATE POLICY standard_weight_certs_update_editor ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'standard-weight-certs' AND (select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK (bucket_id = 'standard-weight-certs' AND (select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS "swcerts delete" ON storage.objects;
CREATE POLICY standard_weight_certs_delete_editor ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'standard-weight-certs' AND (select public.app_current_role()) IN ('admin','editor'));
