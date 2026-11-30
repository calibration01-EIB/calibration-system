DROP POLICY IF EXISTS asset_out_permits_sel ON public.asset_out_permits;
CREATE POLICY asset_out_permits_sel ON public.asset_out_permits
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS asset_out_permits_wr ON public.asset_out_permits;
CREATE POLICY asset_out_permits_wr ON public.asset_out_permits
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS audit_logs_sel ON public.audit_logs;
CREATE POLICY audit_logs_sel ON public.audit_logs
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) = 'admin');

DROP POLICY IF EXISTS audit_logs_wr ON public.audit_logs;
CREATE POLICY audit_logs_wr ON public.audit_logs
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) = 'admin')
  WITH CHECK ((select public.app_current_role()) = 'admin');

DROP POLICY IF EXISTS cal_point_presets_sel ON public.cal_point_presets;
CREATE POLICY cal_point_presets_sel ON public.cal_point_presets
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS cal_point_presets_wr ON public.cal_point_presets;
CREATE POLICY cal_point_presets_wr ON public.cal_point_presets
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS calibration_history_sel ON public.calibration_history;
CREATE POLICY calibration_history_sel ON public.calibration_history
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS calibration_history_wr ON public.calibration_history;
CREATE POLICY calibration_history_wr ON public.calibration_history
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS calibration_records_sel ON public.calibration_records;
CREATE POLICY calibration_records_sel ON public.calibration_records
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS calibration_records_wr ON public.calibration_records;
CREATE POLICY calibration_records_wr ON public.calibration_records
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS cert_sequences_sel ON public.cert_sequences;
CREATE POLICY cert_sequences_sel ON public.cert_sequences
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS cert_sequences_wr ON public.cert_sequences;
CREATE POLICY cert_sequences_wr ON public.cert_sequences
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS cmc_row_sel ON public.cmc_row;
CREATE POLICY cmc_row_sel ON public.cmc_row
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS cmc_row_wr ON public.cmc_row;
CREATE POLICY cmc_row_wr ON public.cmc_row
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS cmc_set_sel ON public.cmc_set;
CREATE POLICY cmc_set_sel ON public.cmc_set
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS cmc_set_wr ON public.cmc_set;
CREATE POLICY cmc_set_wr ON public.cmc_set
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS instruments_sel ON public.instruments;
CREATE POLICY instruments_sel ON public.instruments
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS instruments_wr ON public.instruments;
CREATE POLICY instruments_wr ON public.instruments
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS mass_comparators_sel ON public.mass_comparators;
CREATE POLICY mass_comparators_sel ON public.mass_comparators
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS mass_comparators_wr ON public.mass_comparators;
CREATE POLICY mass_comparators_wr ON public.mass_comparators
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS repair_orders_sel ON public.repair_orders;
CREATE POLICY repair_orders_sel ON public.repair_orders
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS repair_orders_wr ON public.repair_orders;
CREATE POLICY repair_orders_wr ON public.repair_orders
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS standard_cert_values_sel ON public.standard_cert_values;
CREATE POLICY standard_cert_values_sel ON public.standard_cert_values
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS standard_cert_values_wr ON public.standard_cert_values;
CREATE POLICY standard_cert_values_wr ON public.standard_cert_values
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS standard_certs_sel ON public.standard_certs;
CREATE POLICY standard_certs_sel ON public.standard_certs
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS standard_certs_wr ON public.standard_certs;
CREATE POLICY standard_certs_wr ON public.standard_certs
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS standard_weights_sel ON public.standard_weights;
CREATE POLICY standard_weights_sel ON public.standard_weights
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS standard_weights_wr ON public.standard_weights;
CREATE POLICY standard_weights_wr ON public.standard_weights
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS weight_cal_jobs_sel ON public.weight_cal_jobs;
CREATE POLICY weight_cal_jobs_sel ON public.weight_cal_jobs
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS weight_cal_jobs_wr ON public.weight_cal_jobs;
CREATE POLICY weight_cal_jobs_wr ON public.weight_cal_jobs
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

DROP POLICY IF EXISTS weight_cal_points_sel ON public.weight_cal_points;
CREATE POLICY weight_cal_points_sel ON public.weight_cal_points
  FOR SELECT TO anon, authenticated
  USING ((select public.app_current_role()) IS NOT NULL);

DROP POLICY IF EXISTS weight_cal_points_wr ON public.weight_cal_points;
CREATE POLICY weight_cal_points_wr ON public.weight_cal_points
  FOR ALL TO anon, authenticated
  USING ((select public.app_current_role()) IN ('admin','editor'))
  WITH CHECK ((select public.app_current_role()) IN ('admin','editor'));

ALTER TABLE weight_cal_backup.mass_comparators_20260821 ENABLE ROW LEVEL SECURITY;
ALTER TABLE weight_cal_backup.weight_cal_jobs_20260821 ENABLE ROW LEVEL SECURITY;
ALTER TABLE weight_cal_backup.weight_cal_points_20260821 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA weight_cal_backup FROM anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA weight_cal_backup FROM anon, authenticated;
