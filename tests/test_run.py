import run


def test_loopback_hosts_are_recognized():
    assert run._is_loopback_host("127.0.0.1")
    assert run._is_loopback_host("::1")
    assert run._is_loopback_host("localhost")
    assert not run._is_loopback_host("0.0.0.0")
    assert not run._is_loopback_host("192.0.2.20")
