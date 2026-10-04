/* Select this entire block. Every execution starts a NEW session. */
data work.sample;
  length label $30;
  label = '日本語の合成データ';
  value = 42;
run;
proc print data=work.sample;
run;
