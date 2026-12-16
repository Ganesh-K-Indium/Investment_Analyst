"""
NYSE sample files showcase (see app/services/nyse_samples.py). Removable: delete this file and its two lines in app/main.py.

GET    /nyse-samples                 files saved on the server, and the sample files NYSE offers
POST   /nyse-samples/download        {exchange, date}: download one sample file and keep it as CSV
POST   /nyse-samples/demo            download the small demo set (3 files)
GET    /nyse-samples/{file}/rows     its rows, in file order
DELETE /nyse-samples/{file}          remove a saved file
"""
import json
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.auth.deps import get_current_user
from app.database.models import User
from app.services import nyse_samples as svc

router = APIRouter(prefix="/nyse-samples", tags=["Data sources"])


class DownloadBody(BaseModel):
    exchange: str
    date: str


@router.get("")
async def overview(_: User = Depends(get_current_user)) -> Dict[str, Any]:
    try:
        available = json.loads(await svc.list_files())["files"]
    except svc.NyseError:
        available = []                                  # the NYSE site being down must not break the page
    return {"saved": svc.saved(), "available": available, "demo_set": [{"exchange": e, "date": d} for e, d in svc.DEMO_SET], "note": svc.NOTE}


@router.post("/download", status_code=201)
async def download(body: DownloadBody, _: User = Depends(get_current_user)):
    try:
        return await svc.download(body.exchange, body.date)
    except svc.NyseError as e:
        raise HTTPException(422, str(e))


@router.post("/demo")
async def demo(_: User = Depends(get_current_user)):
    done, failed = [], []
    for exchange, date in svc.DEMO_SET:
        try:
            done.append(await svc.download(exchange, date))
        except svc.NyseError as e:
            failed.append({"exchange": exchange, "date": date, "error": str(e)})
    if not done:
        raise HTTPException(502, failed[0]["error"] if failed else "Nothing was downloaded.")
    return {"saved": done, "failed": failed}


@router.get("/{file}/rows")
async def rows(file: str, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200), _: User = Depends(get_current_user)):
    out = svc.saved_rows(file, offset, limit)
    if out is None:
        raise HTTPException(404, "File not found")
    return out


@router.delete("/{file}", status_code=204)
async def delete(file: str, _: User = Depends(get_current_user)):
    if not svc.delete_saved(file):
        raise HTTPException(404, "File not found")
