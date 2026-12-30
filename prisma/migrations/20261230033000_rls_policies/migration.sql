-- Row-Level Security tenant isolation policies.
-- Application connects as table owner (bypasses RLS) and scopes every query
-- by institutionId from auth. These policies protect any non-owner app role
-- using the `app.current_tenant_id` session setting.

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'TenantUser','TenantRole','LearningGroup','Subject','LearningUnit',
    'Instructor','Location','AvailabilitySlot','Student','StudentAvailability',
    'InstructorLocation','InstructorLocationPreference','ScheduleSession',
    'Schedule','SchedulingRun','SchedulingDemand','SchedulingTemplate',
    'AcademicPeriod','SchedulingWindow','SchedulingPeriodConfig',
    'TenantSettings','FeatureFlag','AuditLog','SolverUsage'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING ("institutionId" = current_setting(''app.current_tenant_id'', true)) WITH CHECK ("institutionId" = current_setting(''app.current_tenant_id'', true))',
      tbl
    );
  END LOOP;

  ALTER TABLE "Institution" ENABLE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON "Institution"
    USING (id = current_setting('app.current_tenant_id', true))
    WITH CHECK (id = current_setting('app.current_tenant_id', true));

  ALTER TABLE "RoomAssignment" ENABLE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON "RoomAssignment"
    USING (EXISTS (
      SELECT 1 FROM "ScheduleSession" s
      WHERE s.id = "RoomAssignment"."sessionId"
        AND s."institutionId" = current_setting('app.current_tenant_id', true)
    ))
    WITH CHECK (EXISTS (
      SELECT 1 FROM "ScheduleSession" s
      WHERE s.id = "RoomAssignment"."sessionId"
        AND s."institutionId" = current_setting('app.current_tenant_id', true)
    ));
END $$;
