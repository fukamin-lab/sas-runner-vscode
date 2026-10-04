/* Acceptance sample: intentionally invalid syntax; must never report success. */
data work.intentional_error;
  x = ;
run;
