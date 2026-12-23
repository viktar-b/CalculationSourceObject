# Independent analytical reference benchmarks

This directory holds clean-room `reference.json` fixtures (schema `referenceVersion: "3"`) bound in [`../reports.json`](../reports.json). Every expected value is derived analytically from closed-form structural mechanics and evaluated independently in 60-digit decimal arithmetic. No value is copied from third-party design tables or proprietary software, in accordance with [`../LEGAL.md`](../LEGAL.md).

`node library/scripts/verify-library.mjs` exercises the full `reference.json` verification path for every bound report on its default inputs and fails if any reference case disagrees with `@cs-object/core`. Reference agreement is separate from human engineering approval, which remains required before design use.

## Bound benchmark fixtures

| Report ID | Reference file | Cases | Governing clauses |
| --- | --- | --- | --- |
| `en1993-elastic-constants` | [`en1993-elastic-constants.reference.json`](en1993-elastic-constants.reference.json) | 1 | BS EN 1993-1-1 Cl. 3.2.6 |
| `en1993-perry-robertson-buckling` | [`en1993-perry-robertson-buckling.reference.json`](en1993-perry-robertson-buckling.reference.json) | 2 | BS EN 1993-1-1 Cl. 6.3.1.2 Eq. (6.49) |
| `en1993-chs` | [`en1993-chs.reference.json`](en1993-chs.reference.json) | 2 | BS EN 1993-1-1, EN 10210-2, EN 10219-2 |
| `en1993-tension-resistance` | [`en1993-tension-resistance.reference.json`](en1993-tension-resistance.reference.json) | 2 | BS EN 1993-1-1 Cl. 6.2.3 Eqs. (6.5) to (6.7) |
| `en1993-fillet-weld` | [`en1993-fillet-weld.reference.json`](en1993-fillet-weld.reference.json) | 2 | BS EN 1993-1-8 Cl. 4.5.3 Eqs. (4.1) to (4.4) |

## 1. Elastic shear modulus (`en1993-elastic-constants`)

Inputs: fixed constants `E = 210,000 N/mm^2` and `nu = 0.3`.

```text
G_st = E / (2 * (1 + nu))
     = 210000 / 2.6
     = 1050000 / 13
     = 80769.23076923077 N/mm^2
```

## 2. Perry-Robertson buckling reduction (`en1993-perry-robertson-buckling`)

### Case 1: curve `b` at unit slenderness (`lambda_bar = 1.0`, `alpha = 0.34`)

```text
Phi = 0.5 * (1 + 0.34 * (1.0 - 0.2) + 1.0^2)
    = 0.5 * 2.272
    = 142 / 125
    = 1.136

Phi^2 - lambda_bar^2 = (142^2 - 125^2) / 125^2 = 4539 / 15625
```

Because `lambda_bar = 1`, multiplying numerator and denominator by `Phi - sqrt(Phi^2 - 1)` eliminates the denominator:

```text
chi_0 = chi = 1 / (Phi + sqrt(Phi^2 - 1))
            = Phi - sqrt(Phi^2 - 1)
            = (142 - sqrt(4539)) / 125
            = 0.5970231915935529
```

### Case 2: plateau boundary (`lambda_bar = 0.2`, `alpha = 0.34`)

```text
Phi = 0.5 * (1 + 0 + 0.04) = 13 / 25 = 0.52
chi_0 = chi = 1.0   (Cl. 6.3.1.2(4) plateau for lambda_bar <= 0.2)
```

## 3. Circular hollow section properties (`en1993-chs`)

For outside diameter `d_out`, wall thickness `t`, inner diameter `d_in = d_out - 2 t`, and steel density `rho = 7850 kg/m^3`:

```text
A      = (pi / 4) * (d_out^2 - d_in^2)
m      = A * 7850 / 10^6
A_m    = pi * d_out / 1000
d / t  = d_out / t
I_y    = (pi / 64) * (d_out^4 - d_in^4)
i_y    = sqrt(I_y / A) = sqrt(d_out^2 + d_in^2) / 4
W_el,y = 2 * I_y / d_out
W_pl,y = (d_out^3 - d_in^3) / 6
I_T    = 2 * I_y
W_t    = 2 * W_el,y
A_v,z  = 2 * A / pi = (d_out^2 - d_in^2) / 2
```

### Case 1: default CHS (`d_out = 168.3 mm`, `t = 6.3 mm`, `d_in = 155.7 mm`)

- `d_out^2 - d_in^2 = (168.3 - 155.7) * (168.3 + 155.7) = 12.6 * 324.0 = 4082.4`
- `d_out^2 + d_in^2 = 28324.89 + 24242.49 = 52567.38`
- `A = 1020.6 * pi = 3206.309462253743 mm^2`
- `m = 8.01171 * pi = 25.169529278691883 kg/m`
- `A_m = 0.1683 * pi = 0.5287300435991622 m^2/m`
- `d / t = 187 / 7 = 26.714285714285715`
- `I_y = 3353141.75175 * pi = 10534205.49374301 mm^4`
- `i_y = sqrt(52567.38) / 4 = 57.318943203796074 mm`
- `W_el,y = (6706283.5035 / 168.3) * pi = 125183.66599813441 mm^3`
- `W_pl,y = (4767078.987 - 3774555.693) / 6 = 165420.549 mm^3` (exact)
- `I_T = 6706283.5035 * pi = 21068410.98748602 mm^4`
- `W_t = (13412567.007 / 168.3) * pi = 250367.33199626883 mm^3`
- `A_v,z = 2041.2 mm^2` (exact; `pi` cancels)

### Case 2: integer CHS (`d_out = 200 mm`, `t = 10 mm`, `d_in = 180 mm`)

- `A = 1900 * pi = 5969.026041820607 mm^2`, `m = 14.915 * pi = 46.85685442829177 kg/m`, `A_m = 0.2 * pi = 0.6283185307179586 m^2/m`, `d / t = 20`
- `I_y = 8597500 * pi = 27009842.83923825 mm^4`, `i_y = 5 * sqrt(181) = 67.26812023536856 mm`
- `W_el,y = 85975 * pi = 270098.42839238246 mm^3`, `W_pl,y = 1084000 / 3 = 361333.3333333333 mm^3`
- `I_T = 17195000 * pi = 54019685.6784765 mm^4`, `W_t = 171950 * pi = 540196.8567847649 mm^3`, `A_v,z = 3800 mm^2`

## 4. Axial tension resistance (`en1993-tension-resistance`)

### Case 1: default inputs (UK NA `gamma_M2 = 1.1`, net-section fracture governs)

Inputs: `A = 5380 mm^2`, `A_net = 4800 mm^2`, `f_y = 355 N/mm^2`, `f_u = 470 N/mm^2`, `gamma_M0 = 1.0`, `gamma_M2 = 1.1`.

```text
N_pl,Rd = 5380 * 355 / (1.0 * 1000) = 1909.9 kN
N_u,Rd  = 0.9 * 4800 * 470 / (1.1 * 1000) = 20304 / 11 = 1845.8181818181818 kN
N_t,Rd  = min(1909.9, 20304 / 11) = 1845.8181818181818 kN
```

### Case 2: CEN `gamma_M2 = 1.25` (gross plastic yielding governs)

Inputs: `A = 4000 mm^2`, `A_net = 3800 mm^2`, `f_y = 275 N/mm^2`, `f_u = 430 N/mm^2`, `gamma_M0 = 1.0`, `gamma_M2 = 1.25`.

```text
N_pl,Rd = 4000 * 275 / 1000 = 1100.0 kN
N_u,Rd  = 0.9 * 3800 * 430 / 1250 = 1176.48 kN
N_t,Rd  = min(1100.0, 1176.48) = 1100.0 kN
```

## 5. Fillet weld resistance (`en1993-fillet-weld`)

### Case 1: S355 default inputs (`a_w = 6 mm`, `l_eff = 100 mm`, `f_u = 470 N/mm^2`, `beta_w = 0.9`, `gamma_M2 = 1.25`)

With `beta_w * gamma_M2 = 9 / 8`, `F_w,Ed,tot = 80 kN`, `sigma_perp = 80 N/mm^2`, `tau_perp = 60 N/mm^2`, and `tau_par = 50 N/mm^2`:

```text
f_vw,d         = 470 / (sqrt(3) * 9 / 8) = 3760 / (9 * sqrt(3)) = 241.20411246144366 N/mm^2
F_w,Rd         = 6 * f_vw,d / 1000 = 188 / (75 * sqrt(3))       = 1.447224674768662 kN/mm
F_w,Rd,tot     = 100 * F_w,Rd = 752 / (3 * sqrt(3))             = 144.7224674768662 kN
F_w,Ed         = 80 / 100                                       = 0.8 kN/mm
eta_w,simp     = 0.8 / (188 / (75 * sqrt(3))) = 15 * sqrt(3) / 47 = 0.552782172628365
sigma_w,eq     = sqrt(80^2 + 3 * (60^2 + 50^2)) = 10 * sqrt(247)  = 157.1623364550171 N/mm^2
sigma_w,lim    = 470 / (9 / 8) = 3760 / 9                       = 417.77777777777777 N/mm^2
sigma_perp,lim = 0.9 * 470 / 1.25                               = 338.4 N/mm^2
eta_w,vm       = (10 * sqrt(247)) / (3760 / 9) = 9 * sqrt(247) / 376 = 0.37618644364232817
eta_w,n        = 80 / 338.4 = 100 / 423                         = 0.2364066193853428
eta_w,dir      = max(eta_w,vm, eta_w,n)                         = 0.37618644364232817
```

### Case 2: S235 with compressive throat stress (`a_w = 5 mm`, `l_eff = 100 mm`, `f_u = 360 N/mm^2`, `beta_w = 0.8`, `gamma_M2 = 1.25`)

Here `beta_w * gamma_M2 = 1.0`, `F_w,Ed,tot = 100 kN`, `sigma_perp = -100 N/mm^2` (compression), `tau_perp = 0`, and `tau_par = 100 N/mm^2`:

```text
f_vw,d         = 360 / sqrt(3) = 207.84609690826528 N/mm^2
F_w,Rd         = 1.8 / sqrt(3) = 1.0392304845413263 kN/mm
F_w,Rd,tot     = 180 / sqrt(3) = 103.92304845413264 kN
F_w,Ed         = 1.0 kN/mm
eta_w,simp     = sqrt(3) / 1.8 = 0.9622504486493763
sigma_w,eq     = sqrt((-100)^2 + 3 * (0^2 + 100^2)) = sqrt(40000) = 200.0 N/mm^2
sigma_w,lim    = 360.0 N/mm^2
sigma_perp,lim = 0.9 * 360 / 1.25 = 259.2 N/mm^2
eta_w,vm       = 200 / 360 = 5 / 9 = 0.5555555555555556
eta_w,n        = max(0, -100) / 259.2 = 0.0
eta_w,dir      = max(5 / 9, 0.0) = 0.5555555555555556
```

## Verify individual fixtures locally

Run a non-default reference case directly through the CLI after generating bindings:

```sh
npm run cso -- verify library/calculations/shared/en1993/buckling/perry_robertson.cso.py \
  --function calculate \
  --input slenderness=0.2 \
  --input imperfection_factor=0.34 \
  --reference library/references/en1993-perry-robertson-buckling.reference.json \
  --format json
```
