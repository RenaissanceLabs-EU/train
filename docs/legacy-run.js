const id=new URLSearchParams(location.search).get('id')
location.replace(/^[a-f0-9]{32}$/.test(id)?'./#run='+id:'./')
