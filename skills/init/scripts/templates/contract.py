def _run_contract():
    import os

    results = []
    finished = False

    def expect(ok, message):
        failure = None if ok is True else str(message or "expectation failed")
        if failure is not None:
            os.write(3, b"!")
            if finished:
                # A shutdown callback can run after normal result collection.
                os.write(2, f"Contract failed: {failure}\n".encode())
        results.append(failure)

    check(expect)
    finished = True
    if not results:
        raise AssertionError("No assertions")
    failures = [msg for msg in results if msg is not None]
    if failures:
        raise AssertionError("Contract failed: " + ", ".join(failures))
    os.write(3, b"ok")


_run_contract()
