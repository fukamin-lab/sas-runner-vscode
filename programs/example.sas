data work.example;
  input name $ score;
  datalines;
Alice 91
Bob 84
Carol 88
;
run;

proc means data=work.example;
  var score;
run;
