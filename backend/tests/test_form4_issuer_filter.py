"""A ticker's Form 4 listing on EDGAR also contains filings where that company is only a reporting owner of ANOTHER issuer."""
from ingestion.form4.ingest import _is_other_issuer
from ingestion.form4.parse import Form4Parser

XML = """<ownershipDocument><documentType>4</documentType><periodOfReport>2026-07-28</periodOfReport>
<issuer><issuerCik>0002046000</issuerCik><issuerName>Ethos Technologies Inc.</issuerName><issuerTradingSymbol>LIFE</issuerTradingSymbol></issuer>
<reportingOwner><reportingOwnerId><rptOwnerName>Alphabet Inc.</rptOwnerName></reportingOwnerId>
<reportingOwnerRelationship><isTenPercentOwner>1</isTenPercentOwner></reportingOwnerRelationship></reportingOwner>
</ownershipDocument>"""


def test_the_parser_reads_the_issuer_cik():
    assert Form4Parser().parse_xml(XML)["issuer_cik"] == "0002046000"


def test_a_filing_issued_by_another_company_is_skipped():
    assert _is_other_issuer("0002046000", "0001652044")


def test_the_requested_company_is_kept_whatever_the_zero_padding():
    assert not _is_other_issuer("1652044", "0001652044")


def test_a_filing_without_an_issuer_cik_is_kept():
    assert not _is_other_issuer(None, "0001652044") and not _is_other_issuer("", "0001652044")
