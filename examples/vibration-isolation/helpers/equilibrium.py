"""Dependency-free numerical adapter. Numerical failures raise, never fabricate results."""

import math


def solve_equilibrium(*, force, linear_stiffness, cubic_coefficient):
    if not (
        math.isfinite(force)
        and math.isfinite(linear_stiffness)
        and math.isfinite(cubic_coefficient)
    ):
        raise ArithmeticError(
            "Require finite force, linear_stiffness and cubic_coefficient"
        )
    if force < 0 or linear_stiffness <= 0 or cubic_coefficient < 0:
        raise ValueError(
            "Require force >= 0, linear_stiffness > 0 and cubic_coefficient >= 0"
        )

    def restoring_force(x):
        return (
            linear_stiffness * x
            if cubic_coefficient == 0.0
            else linear_stiffness * x + cubic_coefficient * x**3
        )

    def result_at(x, iterations):
        value = float(x)
        if not math.isfinite(value):
            raise ArithmeticError("Nonfinite displacement")
        residual = float(restoring_force(value) - force)
        if not math.isfinite(residual):
            raise ArithmeticError("Nonfinite residual")
        return {
            "displacement": value,
            "residual": residual,
            "iterations": iterations,
        }

    lower = 0.0
    upper = float(force / linear_stiffness)
    if not math.isfinite(upper):
        raise ArithmeticError("Nonfinite upper displacement bound")
    for iterations in range(1, 201):
        displacement = lower + (upper - lower) / 2.0
        if displacement in (lower, upper):
            lower_imbalance = abs(restoring_force(lower) - force)
            upper_imbalance = abs(restoring_force(upper) - force)
            chosen = lower if lower_imbalance <= upper_imbalance else upper
            return result_at(chosen, iterations)
        restoring = restoring_force(displacement)
        if not math.isfinite(restoring):
            raise ArithmeticError("Nonfinite restoring force")
        if restoring < force:
            lower = displacement
        else:
            upper = displacement
        if upper - lower <= 1e-15 * max(abs(lower), abs(upper)):
            return result_at(lower + (upper - lower) / 2.0, iterations)
    raise ArithmeticError("Equilibrium did not converge within 200 bisections")
