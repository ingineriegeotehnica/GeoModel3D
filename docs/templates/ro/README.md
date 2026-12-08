# Șabloane în limba română

Date inventate, ca exemplu de format. Importă-le împreună (**Import…**), opțional cu fișierul KMZ al amplasamentului.

- `foraje.csv`: pozițiile și cotele. În Stereo 70, **X este Nordul și Y este Estul**: păstrează antetele `Y Stereo70 (Est)` și `X Stereo70 (Nord)`, ca să nu fie inversate. Fără coordonate, forajele își iau poziția din punctele cu același nume din KMZ, iar fără cotă se consideră 0 (cote relative).
- `straturi.csv`: intervalele din fișele de foraj, cu codul stratului și descrierea după NP 074. Fără coloana `Strat`, descrierile sunt grupate automat (Umplutură, Argilă PUCM, Argilă marnoasă, Praf loessoid (PSU), Argilă, Praf, Nisip, Pietriș, Turbă).
- `strate.csv`: denumirea, culoarea și parametrii de calcul pe strat.
- `laborator.csv`: rezultatele de laborator din fișa complexă. `Indice de consistenta` (nu `Ic`, care e indicele CPT), `Indicele porilor` (nu `e`, care e modulul E), `phi_CU` și `c_CU` pentru încercările consolidat-nedrenate.

Un KMZ din Google Earth adaugă conturul amplasamentului (cel mai mare contur închis), amprentele clădirilor (celelalte contururi) și pozițiile forajelor (punctele cu numele lor). Modelul se decupează pe contur.
