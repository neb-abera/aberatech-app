#!/usr/bin/env python3
"""Read an xcodebuild test log on stdin and print test names, one per line.

    scripts/ui-test-outcomes.py hung          started, and never passed or failed
                                              (a pass right after a timeout
                                              does not count)
    scripts/ui-test-outcomes.py failed-twice  failed on every try, never passed
    scripts/ui-test-outcomes.py --self-test   prove both on logs from real runs

test-app.sh runs a hung test once more: the runner that XCTest restarts
after a hang skips it, so -retry-tests-on-failure never retries it.
"""
import re
import sys

LINE = re.compile(r"^Test Case '-\[[^ ]+ ([A-Za-z0-9_]+)\]' (started|passed|failed|exceeded)")


def outcomes(lines):
    started, passed, failed, late = [], set(), {}, set()
    for line in lines:
        m = LINE.match(line)
        if not m:
            continue
        name, what = m.groups()
        if what == "started":
            late.discard(name)
            if name not in started:
                started.append(name)
        elif what == "exceeded":
            late.add(name)
        elif what == "passed":
            # Xcode 27 prints "exceeded execution time allowance" and then
            # "passed" for one run of a test, and counts it as failed
            # (abera-alarms run 49046613979, 13 December 2026). That pass
            # does not count, so the test reads as hung and runs once more.
            if name in late:
                late.discard(name)
            else:
                passed.add(name)
        elif what == "failed":
            failed[name] = failed.get(name, 0) + 1
    hung = [t for t in started if t not in passed and t not in failed]
    twice = [t for t in started if failed.get(t, 0) >= 2 and t not in passed]
    return hung, twice


# Lines from run 47010151438 (2026-12-03), both attempts.
HUNG_RUN = """\
Test Case '-[AberaTechUITests.AppUITests testAddingARequestPutsItOnTheList]' started (Iteration 1 of 2).
Restarting after unexpected exit, crash, or test timeout; summary will include totals from previous launches.
Test Case '-[AberaTechUITests.AppUITests testAFinishedRequestCannotBeEdited]' started (Iteration 1 of 2).
Test Case '-[AberaTechUITests.AppUITests testAFinishedRequestCannotBeEdited]' passed (16.112 seconds).
"""
TWICE_RUN = """\
Test Case '-[AberaTechUITests.AppUITests testAnAppleHealthWeighInIsSentToAberaTech]' started (Iteration 1 of 2).
Test Case '-[AberaTechUITests.AppUITests testAnAppleHealthWeighInIsSentToAberaTech]' failed (31.207 seconds).
Test Case '-[AberaTechUITests.AppUITests testAnAppleHealthWeighInIsSentToAberaTech]' started (Iteration 2 of 2).
Test Case '-[AberaTechUITests.AppUITests testAnAppleHealthWeighInIsSentToAberaTech]' failed (30.170 seconds).
Test Case '-[AberaTechUITests.AppUITests testSigningInOpensHerRequests]' started (Iteration 1 of 2).
Test Case '-[AberaTechUITests.AppUITests testSigningInOpensHerRequests]' failed (9.000 seconds).
Test Case '-[AberaTechUITests.AppUITests testSigningInOpensHerRequests]' started (Iteration 2 of 2).
Test Case '-[AberaTechUITests.AppUITests testSigningInOpensHerRequests]' passed (8.000 seconds).
"""


# Lines from abera-alarms run 49046613979 (2026-12-13).
LATE_PASS_RUN = """\
Test Case '-[AberaTechUITests.AppUITests testAFinishedRequestCannotBeEdited]' started (Iteration 1 of 2).
Test Case '-[AberaTechUITests.AppUITests testAFinishedRequestCannotBeEdited]' exceeded execution time allowance of 2 minutes. The test may have hung; check Xcode's test report for additional diagnostics.
Test Case '-[AberaTechUITests.AppUITests testAFinishedRequestCannotBeEdited]' passed (124.501 seconds).
Test Case '-[AberaTechUITests.AppUITests testSigningInOpensHerRequests]' started (Iteration 1 of 2).
Test Case '-[AberaTechUITests.AppUITests testSigningInOpensHerRequests]' passed (8.000 seconds).
"""
RERUN_PASS = """\
Test Case '-[AberaTechUITests.AppUITests testAFinishedRequestCannotBeEdited]' started.
Test Case '-[AberaTechUITests.AppUITests testAFinishedRequestCannotBeEdited]' passed (20.000 seconds).
"""


def self_test():
    checks = [
        (outcomes(HUNG_RUN.splitlines()), (["testAddingARequestPutsItOnTheList"], []), "a test that hung"),
        (outcomes(TWICE_RUN.splitlines()), ([], ["testAnAppleHealthWeighInIsSentToAberaTech"]),
         "a test that failed twice, beside one that passed on its retry"),
        (outcomes(LATE_PASS_RUN.splitlines()), (["testAFinishedRequestCannotBeEdited"], []),
         "a test marked passed right after it ran out of time"),
        (outcomes((LATE_PASS_RUN + RERUN_PASS).splitlines()), ([], []), "and its rerun's pass"),
        (outcomes([]), ([], []), "an empty log"),
    ]
    failed = 0
    for got, want, what in checks:
        if got != want:
            print(f"self-test FAILED: {what}: got {got}, want {want}", file=sys.stderr)
            failed = 1
    if not failed:
        print("ui-test-outcomes: self-test passed")
    return failed


def main():
    if sys.argv[1:] == ["--self-test"]:
        return self_test()
    if sys.argv[1:] not in (["hung"], ["failed-twice"]):
        print(__doc__, file=sys.stderr)
        return 2
    hung, twice = outcomes(sys.stdin)
    print("\n".join(hung if sys.argv[1] == "hung" else twice))
    return 0


if __name__ == "__main__":
    sys.exit(main())
