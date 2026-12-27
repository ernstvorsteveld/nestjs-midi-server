# Midi to HUE

NestJS Server for Midi message translation to Philips HUE

# Configuration

## Allow usage of self-signed certificates

In `package.json`

``` json
"test": "NODE_TLS_REJECT_UNAUTHORIZED=0 jest",
```

## Curl statement as an example

``` bash
curl -k -X PUT 'https://{{ip}}/clip/v2/resource/light/0018a92e-ba65-4ea3-8abf-91043a1f4b1c' \
-H "Content-Type":"application/json" \
-H "hue-application-key":"{{key}}" \
--data '{"on":{"on":false}}'

```


## Fetch configuration

```bash
# used
curl -k -X GET "https://hue.home.local/clip/v2/resource/light" \
  -H "hue-application-key: YOUR_HUE_APPLICATION_KEY"

# copy result to .device_info/device-info.json


# all devices
curl -k -X GET "https://hue.home.local/clip/v2/resource/device" \
  -H "hue-application-key: YOUR_HUE_APPLICATION_KEY"

```


## Hue info portal

```https://www.account.philips-hue.com/local-integration/Hue```
